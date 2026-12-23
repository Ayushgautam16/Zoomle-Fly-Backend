import { Injectable } from '@nestjs/common';
import { getConfig } from '@zoomle/config';
import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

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

  constructor() {
    const config = getConfig();
    this.from = config.EMAIL_FROM;
    this.transporter = nodemailer.createTransport({
      host: config.SMTP_HOST,
      port: config.SMTP_PORT,
      secure: config.SMTP_PORT === 465,
      ignoreTLS: config.SMTP_HOST === 'localhost' || config.SMTP_HOST === '127.0.0.1',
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
