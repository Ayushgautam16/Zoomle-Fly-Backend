import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Injectable,
  Module,
  NotFoundException,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Response } from 'express';
import { z } from 'zod';
import { ErrorCode } from '@zoomle/contracts';
import { CurrentUser, Realms } from '../../common/auth.guards.js';
import type { RequestWithContext } from '../../common/correlation.middleware.js';
import { ZodValidationPipe } from '../../common/zod-validation.pipe.js';
import { AppConfigService, PrismaService } from '../../infra/infra.module.js';

const uploadMediaSchema = z.object({
  filename: z.string().trim().min(1).max(160),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4']),
  dataBase64: z.string().min(8).max(14_000_000), // ~10 MB binary max in dev direct upload
  visibility: z.enum(['public', 'restricted', 'private']).default('public'),
});

type UploadMediaInput = z.infer<typeof uploadMediaSchema>;

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 10 * 1024 * 1024;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function detectMagicMime(buf: Buffer): string | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')) return 'image/gif';
  if (buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'video/mp4';
  return null;
}

@Injectable()
export class MediaService {
  private readonly storageDir = path.resolve(process.cwd(), '.local-media-store');

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AppConfigService) private readonly appConfig: AppConfigService,
  ) {}

  async uploadBase64(ownerUserId: string, input: UploadMediaInput) {
    const buffer = Buffer.from(input.dataBase64, 'base64');
    if (buffer.length === 0) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Empty file payload' });
    }

    const detectedMime = detectMagicMime(buffer);
    if (!detectedMime || detectedMime !== input.contentType) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: 'File signature does not match declared content type',
      });
    }

    const isVideo = detectedMime.startsWith('video/');
    const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
    if (buffer.length > maxBytes) {
      throw new BadRequestException({
        code: ErrorCode.VALIDATION_ERROR,
        message: `File exceeds maximum allowed size (${Math.floor(maxBytes / (1024 * 1024))} MB)`,
      });
    }

    const id = crypto.randomUUID();
    const ext = detectedMime.split('/')[1] ?? 'bin';
    const objectKey = `${ownerUserId}/${id}.${ext}`;
    const targetPath = path.join(this.storageDir, `${id}.${ext}`);

    await fs.mkdir(this.storageDir, { recursive: true });
    await fs.writeFile(targetPath, buffer);

    const asset = await this.prisma.client.mediaAsset.create({
      data: {
        id,
        ownerUserId,
        bucket: this.appConfig.config.OBJECT_STORAGE_BUCKET,
        objectKey,
        mediaKind: isVideo ? 'video' : 'image',
        mimeType: detectedMime,
        byteSize: buffer.length,
        visibility: input.visibility,
        status: 'ready',
      },
      select: {
        id: true,
        mediaKind: true,
        mimeType: true,
        byteSize: true,
        visibility: true,
        status: true,
        createdAt: true,
      },
    });

    return { ...asset, url: `/api/v1/media/${asset.id}` };
  }

  async getAuthorizedFile(mediaId: string, viewerId: string) {
    if (!UUID_REGEX.test(mediaId)) {
      throw new BadRequestException({ code: ErrorCode.VALIDATION_ERROR, message: 'Invalid media ID' });
    }
    const asset = await this.prisma.client.mediaAsset.findUnique({ where: { id: mediaId } });
    if (!asset || asset.status === 'removed') {
      throw new NotFoundException({ code: ErrorCode.NOT_FOUND, message: 'Media not found' });
    }

    if (asset.visibility !== 'public' && asset.ownerUserId !== viewerId) {
      throw new ForbiddenException({ code: ErrorCode.FORBIDDEN, message: 'Media access denied' });
    }

    const ext = asset.mimeType.split('/')[1] ?? 'bin';
    const filePath = path.join(this.storageDir, `${asset.id}.${ext}`);
    const data = await fs.readFile(filePath);
    return { mimeType: asset.mimeType, data };
  }
}

@Controller('media')
@Realms('customer')
export class MediaController {
  constructor(@Inject(MediaService) private readonly mediaService: MediaService) {}

  @Post('upload')
  async upload(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Body(new ZodValidationPipe(uploadMediaSchema)) body: UploadMediaInput,
  ) {
    return { data: await this.mediaService.uploadBase64(user.userId, body) };
  }

  @Get(':id')
  async serve(
    @CurrentUser() user: NonNullable<RequestWithContext['user']>,
    @Param('id') id: string,
    @Res() res: Response,
  ) {
    const file = await this.mediaService.getAuthorizedFile(id, user.userId);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.send(file.data);
  }
}

@Module({
  controllers: [MediaController],
  providers: [MediaService],
  exports: [MediaService],
})
export class MediaModule {}
