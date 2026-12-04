import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { ConfigService } from '@nestjs/config';
import helmet from 'helmet';
import { AppModule } from './app.module';

import { NestExpressApplication } from '@nestjs/platform-express';
import { join } from 'path';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true, // GitHub webhook signatures are computed over the exact bytes sent
  });
  const configService = app.get(ConfigService);

  // Behind a proxy or load balancer, set TRUST_PROXY (e.g. 1) so rate limits see the client's IP.
  const trustProxy = configService.get<string>('TRUST_PROXY');
  if (trustProxy) app.set('trust proxy', /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);

  // Security headers
  app.use(helmet({ crossOriginResourcePolicy: false }));

  // Static assets
  app.useStaticAssets(join(__dirname, '..', 'uploads'), {
    prefix: '/uploads',
  });

  // CORS
  const corsOrigin = configService.get<string>('CORS_ORIGIN') || 'http://localhost:3000';
  app.enableCors({
    origin: corsOrigin.split(','),
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  });

  // Global validation pipe
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  // API prefix
  const apiPrefix = configService.get<string>('API_PREFIX') || 'api';
  app.setGlobalPrefix(apiPrefix);

  // Swagger documentation
  const config = new DocumentBuilder()
    .setTitle('OnChain.io API')
    .setDescription('Web3 Bounty Platform API - Earn crypto by contributing to open source')
    .setVersion('1.0')
    .addBearerAuth()
    .addTag('auth', 'Wallet-based authentication')
    .addTag('bounties', 'Bounty discovery and management')
    .addTag('submissions', 'Work submissions')
    .addTag('organizations', 'DAO/Organization management')
    .addTag('reputation', 'User reputation and leaderboards')
    .addTag('xp', 'XP ledger')
    .addTag('projects', 'Listed open-source projects')
    .addTag('contributions', 'Verified contributions')
    .addTag('leaderboard', 'Contributor rankings')
    .addTag('passport', 'Public contributor records and badges')
    .addTag('proofs', 'On-chain proofs of contributions')
    .addTag('admin', 'Platform administration')
    .addTag('payments', 'Payment history and receipts')
    .build();
  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup(`${apiPrefix}/docs`, app, document);

  const port = configService.get<number>('PORT') || 3001;
  await app.listen(port);

}

bootstrap();
