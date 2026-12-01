import { Injectable } from '@nestjs/common';
import * as sharp from 'sharp';
import * as fs from 'fs';
import * as path from 'path';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class ImageService {
  private readonly uploadDir = path.join(__dirname, '..', '..', 'uploads');

  constructor() {
    this.ensureUploadDir();
  }

  private ensureUploadDir() {
    if (!fs.existsSync(this.uploadDir)) {
      fs.mkdirSync(this.uploadDir, { recursive: true });
    }
  }

  async compressAndSaveImage(file: Express.Multer.File): Promise<string> {
    const filename = `${uuidv4()}${path.extname(file.originalname).toLowerCase() || '.jpg'}`;
    const filepath = path.join(this.uploadDir, filename);

    // If file is explicitly small enough, just save it, BUT we might want to standardize logs or format.
    // However, requirement says "If > 200kb, compress".
    // Let's maximize compatibility and just run everything through sharp to ensure it's a valid image and sanitize it.
    
    let pipeline = sharp(file.buffer);
    
    // Check metadata to decide if we need aggressive compression
    const metadata = await pipeline.metadata();
    
    // If not resizing, we might just re-encode to ensure size.
    // A simple strategy: Convert to standard format (e.g. jpeg/webp) with quality setting.
    // Let's try to target < 200KB.
    
    // Default strategy: Resize if huge, compress with quality 80.
    if (metadata.width && metadata.width > 2000) {
      pipeline = pipeline.resize(2000); // Reasonable max width
    }

    // Attempt to save with good compression
    // We'll use jpeg for broad compatibility or webp.
    // Let's stick to jpeg or keep original format if possible, but sharp needs explicit 'toFormat' or 'toFile' infers it.
    
    const info = await pipeline
      .jpeg({ quality: 80, mozjpeg: true })
      .toFile(filepath);

    // If still too big, try harder
    if (info.size > 200 * 1024) {
       await sharp(filepath)
         .jpeg({ quality: 60, mozjpeg: true }) // meaningful reduction
         .toBuffer() // re-process
         .then(buffer => fs.promises.writeFile(filepath, buffer));
    }

    return `/uploads/${filename}`;
  }
}
