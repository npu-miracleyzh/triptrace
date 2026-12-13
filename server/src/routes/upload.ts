import { Router, Request, Response } from 'express';
import multer from 'multer';
import { v4 as uuid } from 'uuid';
import { join, basename } from 'path';
import { existsSync, unlinkSync, rmSync, readdirSync, statSync, renameSync } from 'fs';
import { execSync } from 'child_process';
import { cpus } from 'os';
import { EventEmitter } from 'events';
import { parseExif } from '../services/exif.service.js';
import { runClustering } from '../services/cluster.service.js';
import { runNoiseFilter } from '../services/noise-filter.service.js';
import { insertPhotos, getAllPhotoFilePaths, updatePhotoFilePaths, getPhotoClassifications } from '../db/queries.js';
import { Photo } from '../types.js';
import AdmZip from 'adm-zip';
import { DIRS, ensureDir, generateStoredName, isImageFile, isVideoFile, gatherImagesFromDir } from '../core/storage.js';
import { generateThumbnail } from '../services/storage-optimizer.service.js';

ensureDir(DIRS.uploads);
ensureDir(DIRS.temp);

// SSE 进度广播
export const progressEmitter = new EventEmitter();
progressEmitter.setMaxListeners(100);

export interface ProgressEvent {
  type: 'progress' | 'file_done' | 'batch_done' | 'phase';
  current: number;
  total: number;
  jobId?: string;
  error?: string;
  summary?: { uploaded: number; skipped: number; videoCount: number; errors: FileError[]; organized: number };
  filename?: string;
  stage?: string;
  result?: string;
}

interface FileError { filename: string; error: string }

let activeJob: string | null = null;
let latestProgress: ProgressEvent | null = null;
function snapshotProgress(event: ProgressEvent) {
  event.jobId = activeJob ?? undefined;
  latestProgress = event;
  progressEmitter.emit('progress', event);
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, DIRS.uploads),
  filename: (_req, file, cb) => { cb(null, generateStoredName(file.originalname)); },
});

const upload = multer({
  storage,
  limits: { fileSize: 200 * 1024 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = [
      'image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp',
      'application/zip', 'application/x-zip-compressed', 'application/x-zip',
      'video/mp4', 'video/quicktime', 'video/x-msvideo', 'video/webm',
      'video/x-matroska', 'video/3gpp',
    ];
    if (allowed.includes(file.mimetype) || isVideoFile(file.originalname)) {
      cb(null, true);
    } else {
      cb(new Error(`Unsupported file type: ${file.mimetype}`));
    }
  },
});

const router = Router();

// ═══════════════════════ Zip 解压 ═══════════════════════

function extractSmallZip(zipPath: string, logPrefix: string = ''): string[] {
  const images: string[] = [];
  const zip = new AdmZip(zipPath);
  const entries = zip.getEntries();
  const imageEntries = entries.filter(e => !e.isDirectory && isImageFile(e.name));
  const totalImages = imageEntries.length;
  let done = 0, lastPct = 0;
  if (totalImages > 0) console.log(`${logPrefix} 解压中... 共 ${totalImages} 张图片`);

  for (const entry of imageEntries) {
    const safeName = generateStoredName(entry.name);
    const outPath = join(DIRS.uploads, safeName);
    zip.extractEntryTo(entry, DIRS.uploads, false, true, false, safeName);
    images.push(outPath);
    done++;
    const pct = Math.round((done / totalImages) * 100);
    if (Math.floor(pct / 10) > lastPct) { lastPct = Math.floor(pct / 10); console.log(`${logPrefix} 解压进度 ${pct}% (${done}/${totalImages})`); }
  }
  if (totalImages > 0) console.log(`${logPrefix} 解压完成: ${images.length} 张图片`);
  return images;
}

function extractLargeZip(zipPath: string, logPrefix: string = ''): string[] {
  const extractDir = join(DIRS.temp, `_extract_${uuid()}`);
  ensureDir(extractDir);
  try {
    console.log(`${logPrefix} 正在解压大文件，请耐心等待...`);
    const extractStart = Date.now();
    try { execSync(`tar -xf "${zipPath}" -C "${extractDir}"`, { stdio: 'pipe', timeout: 0, maxBuffer: 1024 * 1024 }); }
    catch { execSync(`powershell -Command "Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${extractDir}' -Force"`, { stdio: 'pipe', timeout: 0, maxBuffer: 1024 * 1024 }); }
    console.log(`${logPrefix} 解压完成 [${((Date.now() - extractStart) / 1000).toFixed(1)}s]，正在收集文件...`);

    const allImages = gatherImagesFromDir(extractDir, 10);
    const movedImages: string[] = [];
    for (const imgPath of allImages) {
      try {
        const newName = `${uuid()}.${imgPath.split('.').pop()?.toLowerCase() || 'jpg'}`;
        renameSync(imgPath, join(DIRS.uploads, newName));
        movedImages.push(newName);
      } catch {}
    }
    return movedImages.map(n => join(DIRS.uploads, n));
  } finally {
    try { rmSync(extractDir, { recursive: true }); } catch {}
  }
}

function extractZip(zipPath: string, logPrefix: string = ''): string[] {
  let stat: ReturnType<typeof statSync>;
  try { stat = statSync(zipPath); } catch { return []; }
  const TWO_GIB = 2 * 1024 * 1024 * 1024;
  if (stat.size > TWO_GIB) return extractLargeZip(zipPath, logPrefix);
  console.log(`${logPrefix} 文件大小 ${(stat.size / 1048576).toFixed(1)} MB`);
  return extractSmallZip(zipPath, logPrefix);
}

// ═══════════════════════ 核心处理 ═══════════════════════

/** 处理单张照片：EXIF → GPS 预检（无GPS直接丢弃）→ 入库 → 缩略图 */
interface ImageTask { filePath: string; originalName: string; local?: boolean }

async function processImageFile({ filePath, originalName, local }: ImageTask): Promise<Photo | null> {
  const webPath = `/uploads/${basename(filePath)}`;
  const exif = await parseExif(filePath);
  if (!exif.hasGps || exif.latitude == null || exif.longitude == null) {
    if (!local) { try { unlinkSync(filePath); } catch {} }
    return null;
  }

  const fileStat = statSync(filePath);
  const photoId = uuid();
  const photo: Photo = {
    id: photoId, filename: originalName, file_path: webPath,
    upload_time: new Date().toISOString(),
    latitude: exif.latitude, longitude: exif.longitude,
    shoot_time: exif.shootTime || fileStat.mtime.toISOString(),
    device: exif.device, trip_id: null, stop_id: null, has_gps: true,
  };

  generateThumbnail(filePath, photoId).catch(() => {});
  return photo;
}

/** 并行处理图片批次 */
async function processImageBatch(imageTasks: ImageTask[], errors: FileError[]) {
  const photos: Photo[] = [];

  const CONCURRENCY = Math.max(2, cpus().length);
  const TOTAL = imageTasks.length;
  let completed = 0, skipped = 0;

  snapshotProgress({ type: 'phase', current: 0, total: TOTAL, stage: `开始处理 ${TOTAL} 个文件（并发 ${CONCURRENCY}）` });

  const totalStart = Date.now();
  let lastLogBucket = 0;
  for (let i = 0; i < imageTasks.length; i += CONCURRENCY) {
    const batch = imageTasks.slice(i, i + CONCURRENCY);
    const batchResults = await Promise.all(batch.map(async (task) => {
      try {
        const photo = await processImageFile(task);
        return photo ? { ok: true as const, photo } : { ok: false as const, skip: true as const };
      } catch (err: any) {
        return { ok: false as const, skip: false as const, error: err.message || String(err), filename: task.originalName };
      }
    }));

    const accepted = batchResults.flatMap(r => r.ok ? [r.photo] : []);
    if (accepted.length) await insertPhotos(accepted);
    for (const r of batchResults) {
      completed++;
      if (r.ok) {
        photos.push(r.photo);
        snapshotProgress({ type: 'file_done', current: completed, total: TOTAL, filename: r.photo.filename, result: 'photo' });
      } else if (r.skip) {
        skipped++;
      } else {
        errors.push({ filename: r.filename, error: r.error });
      }
    }

    const pctBucket = Math.floor((completed / TOTAL) * 10);
    if (pctBucket > lastLogBucket) {
      lastLogBucket = pctBucket;
      console.log(`[Upload] 进度 ${pctBucket * 10}% (${completed}/${TOTAL}) · 照片 ${photos.length} 跳过 ${skipped} [${((Date.now() - totalStart) / 1000).toFixed(0)}s]`);
    }
  }

  snapshotProgress({ type: 'phase', current: TOTAL, total: TOTAL, stage: `处理完成: ${photos.length} 照片, ${skipped} 跳过(无GPS), ${errors.length} 错误` });
  return { photos, skipped };
}

/** 组织照片到 photos/ 归档目录 */
async function organizePhotos(photos: Photo[]): Promise<number> {
  if (photos.length === 0) return 0;
  const photoIds = photos.map(p => p.id);
  const classifications = await getPhotoClassifications(photoIds);
  let moved = 0;
  const paths = new Map<string, string>();

  for (const photo of photos) {
    try {
      const category = classifications.get(photo.id) || 'doubt';
      const dateStr = photo.shoot_time ? photo.shoot_time.slice(0, 10) : 'unknown-date';
      const subDir = (category === 'travel' || category === 'daily') ? join(category, dateStr) : category;
      const targetDir = join(DIRS.photos, subDir);
      ensureDir(targetDir);
      const oldPath = join(DIRS.uploads, photo.file_path.split('/').pop()!);
      const newFileName = photo.file_path.split('/').pop()!;
      const newPath = join(targetDir, newFileName);
      if (existsSync(oldPath) && !existsSync(newPath)) {
        renameSync(oldPath, newPath);
        paths.set(photo.id, `/photos/${subDir.replace(/\\/g, '/')}/${newFileName}`);
        moved++;
      }
    } catch (err: any) {
      console.error(`[Organize] 归档失败: ${photo.filename}`, err?.message);
    }
    if (paths.size >= 100) { await updatePhotoFilePaths(paths); paths.clear(); }
  }
  await updatePhotoFilePaths(paths);
  console.log(`[Organize] 已归档 ${moved}/${photos.length} 张照片`);
  return moved;
}

/** 后台异步处理流水线：EXIF入库 → 噪音过滤 → 聚类 → 归档 */
async function processInBackground(imageTasks: ImageTask[], videoCount: number, errors: FileError[]) {
  const total = imageTasks.length;
  try {
    const { photos, skipped } = await processImageBatch(imageTasks, errors);
    if (photos.length) {
      await runNoiseFilter();
      await runClustering();
    }
    const organized = await organizePhotos(photos);
    snapshotProgress({ type: 'batch_done', current: total, total,
      summary: { uploaded: photos.length, skipped, videoCount, errors, organized } });
  } catch (err) {
    snapshotProgress({ type: 'batch_done', current: 0, total, error: String(err) });
  } finally {
    activeJob = null;
  }
}

function startBatch(imageTasks: ImageTask[], videoCount: number, errors: FileError[] = []) {
  const jobId = uuid();
  activeJob = jobId;
  void processInBackground(imageTasks, videoCount, errors);
  return jobId;
}

// ═══════════════════════ 路由 ═══════════════════════

/** POST /api/upload */
router.post('/', upload.array('photos', 500), async (req: Request, res: Response) => {
  try {
    const files = req.files as Express.Multer.File[];
    if (!files || files.length === 0) {
      res.status(400).json({ error: 'No files uploaded' }); return;
    }

    let videoCount = 0;
    if (activeJob) { res.status(409).json({ error: '已有导入任务处理中，请稍后重试' }); return; }
    const imageTasks: ImageTask[] = [];
    ensureDir(DIRS.videos);

    const errors: FileError[] = [];
    for (const file of files) {
      try {
        const ext = file.originalname.split('.').pop()?.toLowerCase() || '';
        if (isVideoFile(file.originalname)) {
          renameSync(file.path, join(DIRS.videos, file.path.split(/[/\\]/).pop()!));
          videoCount++;
        } else if (ext === 'zip') {
          for (const imgPath of extractZip(file.path, '[Upload] ')) {
            if (isVideoFile(imgPath)) { renameSync(imgPath, join(DIRS.videos, imgPath.split(/[/\\]/).pop()!)); videoCount++; }
            else imageTasks.push({ filePath: imgPath, originalName: imgPath.split(/[/\\]/).pop() || 'unknown.jpg' });
          }
          try { unlinkSync(file.path); } catch {}
        } else {
          imageTasks.push({ filePath: file.path, originalName: file.originalname });
        }
      } catch (err: any) {
        errors.push({ filename: file.originalname, error: String(err) });
        console.error(`[Upload] Failed to process ${file.originalname}:`, err?.message);
      }
    }

    console.log(`[Upload] 共 ${imageTasks.length} 张图片待处理`);
    const jobId = startBatch(imageTasks, videoCount, errors);

    res.status(202).json({
      accepted: true, jobId, fileCount: imageTasks.length,
      message: `已接收 ${imageTasks.length} 个文件，正在后台处理`,
      progressUrl: '/api/upload/progress',
    });
  } catch (err: any) {
    console.error('[Upload] Error:', err);
    res.status(500).json({ error: err.message });
  }
});

/** GET /api/upload/local-files */
router.get('/local-files', async (_req: Request, res: Response) => {
  try {
    const processedPaths = await getAllPhotoFilePaths();
    const allFiles = readdirSync(DIRS.uploads)
      .filter(f => {
        const ext = f.split('.').pop()?.toLowerCase() || '';
        if (!['zip', 'jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'gif', 'bmp', 'tiff', 'tif'].includes(ext)) return false;
        if (!f.toLowerCase().endsWith('.zip') && processedPaths.has(`/uploads/${f}`)) return false;
        return true;
      })
      .map(f => {
        const stat = statSync(join(DIRS.uploads, f));
        return { name: f, size: stat.size, sizeFormatted: stat.size >= 1073741824 ? `${(stat.size / 1073741824).toFixed(1)} GB` : `${(stat.size / 1048576).toFixed(1)} MB`, modified: stat.mtime.toISOString(), isZip: f.toLowerCase().endsWith('.zip') };
      })
      .sort((a, b) => b.size - a.size);
    res.json({ files: allFiles, dir: DIRS.uploads });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

/** POST /api/upload/process-local */
router.post('/process-local', async (req: Request, res: Response) => {
  try {
    const { filename, filenames } = req.body as { filename?: string; filenames?: string[] };
    const processed = await getAllPhotoFilePaths();
    const targets = [...new Set(filenames || (filename ? [filename] : []))]
      .filter(f => !processed.has('/uploads/' + f));
    if (targets.length === 0) { res.status(400).json({ error: '请提供 filename 或 filenames' }); return; }

    for (const f of targets) {
      if (typeof f !== 'string' || basename(f) !== f || !f || f === '.' || f === '..') {
        res.status(400).json({ error: '请选择上传目录内的文件' }); return;
      }
      if (!existsSync(join(DIRS.uploads, f))) { res.status(404).json({ error: `文件不存在: ${f}` }); return; }
    }

    if (activeJob) { res.status(409).json({ error: '已有导入任务处理中，请稍后重试' }); return; }
    const imageTasks: ImageTask[] = [];
    let videoCount = 0;
    ensureDir(DIRS.videos);

    for (const f of targets) {
      const filePath = join(DIRS.uploads, f);
      const ext = f.split('.').pop()?.toLowerCase() || '';
      if (isVideoFile(f)) {
        renameSync(filePath, join(DIRS.videos, f)); videoCount++;
      } else if (ext === 'zip') {
        for (const imgPath of extractZip(filePath, '[ProcessLocal] ')) {
          if (isVideoFile(imgPath)) { renameSync(imgPath, join(DIRS.videos, basename(imgPath))); videoCount++; }
          else imageTasks.push({ filePath: imgPath, originalName: basename(imgPath) });
        }
        // 本地 ZIP 由用户管理，保留源文件。
      } else {
        imageTasks.push({ filePath, originalName: f, local: true });
      }
    }

    console.log(`[ProcessLocal] 共 ${imageTasks.length} 张图片待处理`);
    const jobId = startBatch(imageTasks, videoCount);

    res.status(202).json({
      accepted: true, jobId, fileCount: imageTasks.length,
      message: `已接收 ${imageTasks.length} 个文件，正在后台处理`,
      progressUrl: '/api/upload/progress',
    });
  } catch (err: any) { res.status(500).json({ error: err.message }); }
});

/** GET /api/upload/progress/status — JSON 轮询 */
router.get('/progress/status', (_req: Request, res: Response) => {
  if (latestProgress) res.json(latestProgress);
  else res.json({ type: 'idle', current: 0, total: 0, stage: '等待处理' });
});

/** GET /api/upload/progress — SSE */
router.get('/progress', (req: Request, res: Response) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
  if (latestProgress) res.write(`data: ${JSON.stringify(latestProgress)}\n\n`);
  else res.write(`data: ${JSON.stringify({ type: 'connected', current: 0, total: 0 })}\n\n`);

  const onProgress = (event: ProgressEvent) => { try { res.write(`data: ${JSON.stringify(event)}\n\n`); } catch { cleanup(); } };
  const cleanup = () => { progressEmitter.off('progress', onProgress); try { res.end(); } catch {} };
  progressEmitter.on('progress', onProgress);
  req.on('close', cleanup);
  const heartbeat = setInterval(() => { try { res.write(': heartbeat\n\n'); } catch { cleanup(); } }, 15000);
  req.on('close', () => clearInterval(heartbeat));
});

// Multer 错误处理
router.use((err: any, _req: Request, res: Response, next: any) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') { res.status(413).json({ error: '文件过大' }); return; }
    if (err.code === 'LIMIT_FILE_COUNT') { res.status(413).json({ error: '文件数量超过限制' }); return; }
    res.status(400).json({ error: err.message }); return;
  }
  if (err?.message) { res.status(400).json({ error: err.message }); return; }
  next(err);
});

export default router;
