/**
 * 图片工具函数
 * 提供图片预处理、格式检测等共用能力
 * 为 TripMap (EXIF解析) 和 DocuClassify (OCR预处理) 共享
 */

import { readFileSync } from 'fs';

/** 图片尺寸信息 */
export interface ImageDimensions {
  width: number;
  height: number;
}

/** 图片基本信息 */
export interface ImageInfo {
  format: string;
  dimensions: ImageDimensions | null;
  fileSize: number;
}

/**
 * 检测图片格式（基于文件头 magic bytes）
 * 比扩展名更可靠
 */
export function detectImageFormat(filePath: string): string | null {
  try {
    const buffer = readFileSync(filePath);
    return detectImageFormatFromBuffer(buffer);
  } catch {
    return null;
  }
}

/** 从 buffer 检测图片格式（避免重复读文件） */
export function detectImageFormatFromBuffer(buffer: Buffer): string | null {
  if (buffer.length < 4) return null;

  const head = buffer.slice(0, 4);

  // JPEG: FF D8 FF
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  // PNG: 89 50 4E 47
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47) return 'png';
  // GIF: 47 49 46
  if (head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46) return 'gif';
  // WebP: 52 49 46 46 ... 57 45 42 50
  if (buffer.length >= 12 &&
      head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
      buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50) return 'webp';
  // BMP: 42 4D
  if (head[0] === 0x42 && head[1] === 0x4d) return 'bmp';
  // HEIC/HEIF: ftyp box
  if (buffer.length >= 12 &&
      head[4] === 0x66 && head[5] === 0x74 && head[6] === 0x79 && head[7] === 0x70) {
    const brand = String.fromCharCode(head[8], head[9], head[10], head[11]);
    if (brand === 'heic' || brand === 'heix' || brand === 'hevc' || brand === 'heim') return 'heic';
    if (brand === 'mif1' || brand === 'msf1') return 'heif';
  }
  // TIFF: 49 49 2A 00 (little-endian) or 4D 4D 00 2A (big-endian)
  if ((head[0] === 0x49 && head[1] === 0x49 && head[2] === 0x2a && head[3] === 0x00) ||
      (head[0] === 0x4d && head[1] === 0x4d && head[2] === 0x00 && head[3] === 0x2a)) return 'tiff';

  return null;
}

/** 获取图片基本信息 */
export function getImageInfo(filePath: string): ImageInfo | null {
  try {
    const buffer = readFileSync(filePath);
    const format = detectImageFormatFromBuffer(buffer);
    const dimensions = getDimensions(buffer, format);
    return {
      format: format || 'unknown',
      dimensions,
      fileSize: buffer.length,
    };
  } catch {
    return null;
  }
}

/** 从图片 buffer 中提取尺寸（支持 JPEG、PNG、GIF、WebP、BMP） */
function getDimensions(buffer: Buffer, format: string | null): ImageDimensions | null {
  try {
    switch (format) {
      case 'jpeg': return getJpegDimensions(buffer);
      case 'png': return getPngDimensions(buffer);
      case 'gif': return getGifDimensions(buffer);
      case 'webp': return getWebpDimensions(buffer);
      case 'bmp': return getBmpDimensions(buffer);
      default: return null;
    }
  } catch {
    return null;
  }
}

function getJpegDimensions(buffer: Buffer): ImageDimensions | null {
  let i = 2;
  while (i < buffer.length) {
    if (buffer[i] !== 0xff) break;
    const marker = buffer[i + 1];
    if (marker === 0xc0 || marker === 0xc2) {
      return {
        height: buffer.readUInt16BE(i + 5),
        width: buffer.readUInt16BE(i + 7),
      };
    }
    i += 2 + buffer.readUInt16BE(i + 2);
  }
  return null;
}

function getPngDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 24) return null;
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

function getGifDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 10) return null;
  return {
    width: buffer.readUInt16LE(6),
    height: buffer.readUInt16LE(8),
  };
}

function getBmpDimensions(buffer: Buffer): ImageDimensions | null {
  if (buffer.length < 26) return null;
  return {
    width: buffer.readUInt32LE(18),
    height: buffer.readUInt32LE(22),
  };
}

function getWebpDimensions(buffer: Buffer): ImageDimensions | null {
  // WebP 容器：RIFF(12) + 可变 chunk
  // Lossy (VP8 ): chunk "VP8 " 后跟 10 字节 frame header
  // Lossless (VP8L): chunk "VP8L" 后跟 5 字节 signature + 28-bit width/height
  // Extended (VP8X): chunk "VP8X" 后跟 10 字节，width/height 为 24-bit + 1 填充
  if (buffer.length < 30) return null;

  // 检查 RIFF + WEBP
  const isWebp = buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
    buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50;
  if (!isWebp) return null;

  // chunk fourcc 在偏移 12
  const fourcc = String.fromCharCode(buffer[12], buffer[13], buffer[14], buffer[15]);

  if (fourcc === 'VP8 ' && buffer.length >= 30) {
    // Lossy: 10-byte frame header at offset 20, width/height as 14-bit LE values
    const w = buffer.readUInt16LE(26) & 0x3fff;
    const h = buffer.readUInt16LE(28) & 0x3fff;
    if (w > 0 && h > 0) return { width: w, height: h };
  } else if (fourcc === 'VP8L' && buffer.length >= 30) {
    // Lossless: 1-byte signature at offset 20, followed by 4 bytes with 14-bit w/h
    const b0 = buffer[21], b1 = buffer[22], b2 = buffer[23], b3 = buffer[24];
    const w = 1 + ((b1 & 0x3f) << 8 | b0);
    const h = 1 + ((b3 & 0x0f) << 10 | b2 << 2 | (b1 & 0xc0) >> 6);
    if (w > 0 && h > 0) return { width: w, height: h };
  } else if (fourcc === 'VP8X' && buffer.length >= 30) {
    // Extended: 4 bytes flags at offset 20, then 3-byte w + 3-byte h
    const w = (buffer[24] | buffer[25] << 8 | buffer[26] << 16) + 1;
    const h = (buffer[27] | buffer[28] << 8 | buffer[29] << 16) + 1;
    if (w > 0 && h > 0) return { width: w, height: h };
  }

  return null;
}

/**
 * 图片预处理：转换为 base64（用于 API 调用）
 */
export function imageToBase64(filePath: string): { base64: string; mimeType: string } | null {
  try {
    const buffer = readFileSync(filePath);
    const format = detectImageFormat(filePath) || 'jpeg';
    const mimeMap: Record<string, string> = {
      jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif',
      webp: 'image/webp', bmp: 'image/bmp', tiff: 'image/tiff',
    };
    return {
      base64: buffer.toString('base64'),
      mimeType: mimeMap[format] || 'image/jpeg',
    };
  } catch {
    return null;
  }
}
