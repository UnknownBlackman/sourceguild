import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersService } from './users.service';

@Module({
  imports: [TypeOrmModule.forFeature([])], // User entity to be created in Part B
  providers: [UsersService],
  exports: [UsersService],
})
export class UsersModule {}
