import 'dotenv/config';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { json, urlencoded } from 'express';
import { AppModule } from './app.module';

function requireSecret(name: string) {
  const value = process.env[name];
  if (!value || value.length < 32) throw new Error(`${name} must be configured with at least 32 characters`);
}

function allowedOrigins(): string[] {
  return String(process.env.CORS_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',').map((item) => item.trim()).filter(Boolean);
}

async function bootstrap() {
  requireSecret('JWT_SECRET');
  requireSecret('SCORE_PROFILE_HMAC_SECRET');
  requireSecret('ADMIN_OPERATION_SECRET');
  const app = await NestFactory.create(AppModule);
  const expressApp = app.getHttpAdapter().getInstance();
  if (typeof expressApp.set === 'function') expressApp.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 1));
  app.use(json({ limit: '10mb' }));
  app.use(urlencoded({ extended: true, limit: '10mb' }));
  const origins = allowedOrigins();
  app.enableCors({
    credentials: true,
    origin(origin, callback) {
      if (!origin || origins.includes(origin)) return callback(null, true);
      return callback(new Error('CORS origin denied'), false);
    },
  });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  await app.listen(Number(process.env.PORT) || 3000, process.env.HOST || '127.0.0.1');
}
bootstrap();
