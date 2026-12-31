import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from './app.module';
import { env } from './common/env';

export function configureApp(app: INestApplication) {
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );
  app.use(cookieParser());
  app.enableCors({
    origin: [
      env.webUrl,
      env.organizerUrl,
      env.adminUrl,
      'http://localhost:3000',
      'http://localhost:3001',
      'http://localhost:3002',
    ],
    credentials: true,
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-Event-Unlock',
      'Idempotency-Key',
      'X-Pass-Token',
      'X-Pass-Session',
    ],
  });
  app.setGlobalPrefix('api/v1');

  if (process.env.VERCEL !== '1') {
    try {
      const swaggerConfig = new DocumentBuilder()
        .setTitle('Evlentia API')
        .setDescription('One Platform. Every Event. — REST API')
        .setVersion('1.0.0')
        .addBearerAuth()
        .build();
      const document = SwaggerModule.createDocument(app, swaggerConfig);
      SwaggerModule.setup('api/docs', app, document);
    } catch {
      // Swagger static UI assets are optional in bundled serverless environments
    }
  }
}

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  await app.listen(env.port);
  console.log(`Evlentia API listening on http://localhost:${env.port}/api/v1 (docs: /api/docs)`);
}

if (require.main === module) {
  bootstrap();
}
