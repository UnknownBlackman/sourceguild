import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { BountiesModule } from './bounties/bounties.module';
import { SubmissionsModule } from './submissions/submissions.module';
import { OrganizationsModule } from './organizations/organizations.module';
import { RepositoriesModule } from './repositories/repositories.module';
import { ReputationModule } from './reputation/reputation.module';
import { PaymentsModule } from './payments/payments.module';
import { BlockchainModule } from './blockchain/blockchain.module';
import { StatsModule } from './stats/stats.module';
import { UsersModule } from './users/users.module';
import { NotificationsModule } from './notifications/notifications.module';
import { CommonModule } from './common/common.module';
import { EscrowSyncModule } from './escrow-sync/escrow-sync.module';
import { DisputesModule } from './disputes/disputes.module';
import { GitHubModule } from './github/github.module';
import { XpModule } from './xp/xp.module';
import { SettingsModule } from './settings/settings.module';
import { ContributionsModule } from './contributions/contributions.module';
import { ContributionSyncModule } from './contributions/contribution-sync.module';
import { ProjectsModule } from './projects/projects.module';
import { LeaderboardModule } from './leaderboard/leaderboard.module';
import { PassportModule } from './passport/passport.module';
import { ProofsModule } from './proofs/proofs.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    PrismaModule,
    AuthModule,
    BountiesModule,
    SubmissionsModule,
    OrganizationsModule,
    RepositoriesModule,
    ReputationModule,
    XpModule,
    SettingsModule,
    ContributionsModule,
    ContributionSyncModule,
    ProjectsModule,
    LeaderboardModule,
    PassportModule,
    ProofsModule,
    PaymentsModule,
    BlockchainModule,
    StatsModule,
    UsersModule,
    NotificationsModule,
    CommonModule,
    EscrowSyncModule,
    DisputesModule,
    GitHubModule,
  ],
})
export class AppModule {}
