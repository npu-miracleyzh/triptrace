import { readFileSync } from 'fs';
import exifreader from 'exifreader';
import type { ExifData } from '../types.js';

/** 解析图片 EXIF 元数据 */
export async function parseExif(filePath: string): Promise<ExifData> {
  const buffer = readFileSync(filePath);
  const tags = exifreader.load(buffer);

  const result: ExifData = {
    latitude: null,
    longitude: null,
    shootTime: null,
    device: null,
    hasGps: false,
  };

  // 提取 GPS 坐标（兼容 exifreader 返回的多种格式）
  const lat = tags['GPSLatitude'];
  const latRef = tags['GPSLatitudeRef'];
  const lng = tags['GPSLongitude'];
  const lngRef = tags['GPSLongitudeRef'];

  const latValue = extractGpsValue(lat, latRef);
  const lngValue = extractGpsValue(lng, lngRef);

  if (latValue !== null && lngValue !== null && (latValue !== 0 || lngValue !== 0) && Math.abs(latValue) <= 90 && Math.abs(lngValue) <= 180) {
    result.latitude = latValue;
    result.longitude = lngValue;
    result.hasGps = true;
  }

  // 提取拍摄时间
  const dateTimeOriginal = tags['DateTimeOriginal'];
  if (dateTimeOriginal) {
    const dtStr = extractStringValue(dateTimeOriginal);
    if (dtStr && typeof dtStr === 'string') {
      // EXIF 格式: "2024:07:15 14:30:00"
      const parsed = parseExifDate(dtStr);
      if (parsed) {
        result.shootTime = parsed.toISOString();
      }
    }
  }

  // 提取设备信息
  const make = tags['Make'];
  const model = tags['Model'];
  if (make || model) {
    const makeStr = extractStringValue(make);
    const modelStr = extractStringValue(model);
    if (makeStr && modelStr) {
      result.device = `${makeStr} ${modelStr}`;
    } else {
      result.device = makeStr || modelStr || null;
    }
  }

  return result;
}

/**
 * 从 EXIF GPS tag 中提取十进制度数
 * exifreader 可能返回：number | number[] | {value: number[]} | {description: "39°54'15\" N"} | string
 */
function extractGpsValue(tag: any, refTag: any): number | null {
  if (tag == null) return null;

  let decimal: number | null = null;

  // 1. 纯数字 — 已是十进制
  if (typeof tag === 'number') {
    decimal = tag;
  }
  // 2. 纯数字数组 [度, 分, 秒]
  else if (Array.isArray(tag) && tag.length >= 1 && tag.every((v: any) => typeof v === 'number')) {
    decimal = dmsToDecimal(tag as number[]);
  }
  // 3. exifreader 对象 { value, description }
  else if (typeof tag === 'object') {
    // 3a. description 是数字（exifreader v4 最常见：28.627030555555557）
    if (typeof tag.description === 'number') {
      decimal = tag.description;
    }
    // 3b. description 是字符串（DMS "39°54'15\" N" 或十进制 "28.6270"）
    else if (typeof tag.description === 'string') {
      const f = parseFloat(tag.description);
      decimal = !isNaN(f) ? f : parseDmsString(tag.description);
    }
    // 3c. value 是纯数字
    else if (typeof tag.value === 'number') {
      decimal = tag.value;
    }
    // 3d. value 是数字数组 [度, 分, 秒]
    else if (Array.isArray(tag.value) && tag.value.length >= 1 && tag.value.every((v: any) => typeof v === 'number')) {
      decimal = dmsToDecimal(tag.value as number[]);
    }
    // 3e. value 是有理数对数组 [[28,1],[37,1],[3731,100]]（exifreader 原始格式）
    else if (Array.isArray(tag.value) && tag.value.length >= 1 && tag.value.every((v: any) => Array.isArray(v) && v.length === 2)) {
      const dms = tag.value.map(([num, den]: [number, number]) => den !== 0 ? num / den : 0);
      decimal = dmsToDecimal(dms);
    }
  }
  // 4. 纯字符串
  else if (typeof tag === 'string') {
    const f = parseFloat(tag);
    decimal = !isNaN(f) ? f : parseDmsString(tag);
  }

  if (decimal === null || isNaN(decimal)) return null;

  // 处理南纬/西经（exifreader 返回 "South latitude" / "West longitude" 等）
  const ref = extractStringValue(refTag);
  if (ref && (ref.startsWith('S') || ref.startsWith('s') || ref.startsWith('W') || ref.startsWith('w'))) {
    decimal = -Math.abs(decimal);
  }

  return decimal;
}

/** 解析 "39°54'15.6\" N" 或 "39 54 15.6" 格式的 DMS 字符串 */
function parseDmsString(str: string): number | null {
  // 格式: 39°54'15.6" N 或 39 54 15.6
  const match = str.match(/(\d+\.?\d*)\s*[°d]?\s*(\d+\.?\d*)\s*['′m]?\s*(\d+\.?\d*)\s*["″s]?/);
  if (match) {
    return dmsToDecimal([parseFloat(match[1]), parseFloat(match[2]), parseFloat(match[3])]);
  }
  return null;
}

/** DMS (度分秒) 转十进制度 */
function dmsToDecimal(dms: number[]): number {
  if (dms.length < 3) return dms[0] || 0;
  return dms[0] + dms[1] / 60 + dms[2] / 3600;
}

/** 解析 EXIF 日期字符串（兼容多种格式） */
function parseExifDate(str: string): Date | null {
  // 格式1: "2024:07:15 14:30:00"
  let m = str.match(/^(\d{4}):(\d{2}):(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);

  // 格式2: "2024-07-15T14:30:00"
  m = str.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);

  // 格式3: "2024-07-15 14:30:00"
  m = str.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})/);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);

  // 格式4: ISO "2024-07-15T14:30:00.000Z"
  const d = new Date(str);
  if (!isNaN(d.getTime())) return d;

  return null;
}

/** 从 EXIF tag 中提取字符串值 */
function extractStringValue(tag: any): string | null {
  if (!tag) return null;
  if (typeof tag === 'string') return tag.trim();
  if (typeof tag.description === 'string') return tag.description.trim();
  if (tag.value != null) return extractStringValue(tag.value);
  if (Array.isArray(tag) && tag.length > 0) {
    // 可能是字符串数组
    const val = tag[0];
    return typeof val === 'string' ? val : null;
  }
  return null;
}

/** 仅返回完整的 EXIF 内嵌缩略图。 */
export async function extractThumbnail(filePath: string): Promise<{ buffer: Buffer; format: string } | null> {
  try {
    const fileBuffer = readFileSync(filePath);

    // 尝试提取 EXIF 内嵌缩略图
    const tags = exifreader.load(fileBuffer);
    const thumbnail = tags['Thumbnail'];
    if (thumbnail && thumbnail.image) {
      const format = thumbnail.type === 'image/jpeg' ? 'jpg' : 'png';
      // thumbnail.image 可能是 ArrayBuffer 或 Uint8Array
      return {
        buffer: Buffer.isBuffer(thumbnail.image) ? thumbnail.image : Buffer.from(thumbnail.image),
        format,
      };
    }

    return null;
  } catch {
    return null;
  }
}
