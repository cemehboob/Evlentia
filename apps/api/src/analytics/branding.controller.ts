import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { BrandAssetVariant } from '@eventora/db';
import { reportSettingSchema } from '@eventora/contracts';
import { BrandingService } from './branding.service';
import {
  AdminGuard,
  AuthContext,
  CurrentAuth,
  RequireSuperAdmin,
} from '../common/auth.guard';
import { ZodValidationPipe } from '../common/zod.pipe';

@ApiTags('Admin Branding')
@Controller('admin/branding')
@UseGuards(AdminGuard)
export class BrandingController {
  constructor(private readonly branding: BrandingService) {}

  @Get()
  async getBranding() {
    const [settings, assets] = await Promise.all([
      this.branding.getSettings(null),
      this.branding.listAssets(null),
    ]);
    return { settings, assets };
  }

  @Put('settings')
  @RequireSuperAdmin()
  updateSettings(
    @CurrentAuth() ctx: AuthContext,
    @Body(new ZodValidationPipe(reportSettingSchema))
    body: {
      headerPosition: 'LEFT' | 'CENTER' | 'RIGHT';
      logoSize: 'SM' | 'MD' | 'LG';
      footerText: string;
      accentColor: string;
      confidentialityNote: string;
      coBrandingEnabled: boolean;
    },
    @Req() req: Request,
  ) {
    return this.branding.updateSettings(ctx.user.id, body, req, null);
  }

  @Post('assets')
  @RequireSuperAdmin()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }))
  uploadAsset(
    @CurrentAuth() ctx: AuthContext,
    @Query('variant') variant: string | undefined,
    @UploadedFile()
    file: { buffer: Buffer; size: number; originalname?: string; mimetype?: string } | undefined,
    @Req() req: Request,
  ) {
    const v: BrandAssetVariant =
      variant === 'DARK' || variant === 'SQUARE' ? variant : 'LIGHT';
    return this.branding.uploadAsset(ctx.user.id, v, file, req, null);
  }

  @Post('assets/:id/activate')
  @RequireSuperAdmin()
  activate(@Param('id') id: string, @CurrentAuth() ctx: AuthContext, @Req() req: Request) {
    return this.branding.activateAsset(id, ctx.user.id, req);
  }

  @Post('assets/:id/archive')
  @RequireSuperAdmin()
  archive(@Param('id') id: string, @CurrentAuth() ctx: AuthContext, @Req() req: Request) {
    return this.branding.archiveAsset(id, ctx.user.id, req);
  }

  @Delete('assets/:id')
  @RequireSuperAdmin()
  remove(@Param('id') id: string, @CurrentAuth() ctx: AuthContext, @Req() req: Request) {
    return this.branding.deleteAsset(id, ctx.user.id, req);
  }

  @Get('preview-pdf')
  async previewPdf(@Res() res: Response) {
    const buf = await this.branding.previewPdfBuffer();
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="evlentia-branding-preview.pdf"');
    res.send(buf);
  }
}
