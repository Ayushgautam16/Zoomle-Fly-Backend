import { Inject, Injectable } from '@nestjs/common';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { AppConfigService } from './infra.module.js';

export interface EmailSendPayload {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

@Injectable()
export class EmailService {
  private readonly transporter: Transporter;
  private readonly from: string;

  constructor(@Inject(AppConfigService) appConfig: AppConfigService) {
    this.from = appConfig.config.EMAIL_FROM;
    this.transporter = nodemailer.createTransport({
      host: appConfig.config.SMTP_HOST,
      port: appConfig.config.SMTP_PORT,
      secure: appConfig.config.SMTP_PORT === 465,
      ignoreTLS: appConfig.config.SMTP_HOST === 'localhost' || appConfig.config.SMTP_HOST === '127.0.0.1',
    });
  }

  async send(payload: EmailSendPayload): Promise<{ messageId: string }> {
    const info = await this.transporter.sendMail({
      from: this.from,
      to: payload.to,
      subject: payload.subject,
      text: payload.text,
      html: payload.html,
    });
    return { messageId: info.messageId };
  }
}
