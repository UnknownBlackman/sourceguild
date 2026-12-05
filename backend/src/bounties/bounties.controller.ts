import { Controller, Get, Post, Put, Patch, Delete, Body, Param, Query, UseGuards, Request } from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth, ApiQuery } from '@nestjs/swagger';
import { BountiesService } from './bounties.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CreateBountyDto } from './dto/create-bounty.dto';
import { FilterBountiesDto } from './dto/filter-bounties.dto';
import { UpdateEscrowDto } from './dto/update-escrow.dto';

@ApiTags('bounties')
@Controller('bounties')
export class BountiesController {
  constructor(private bountiesService: BountiesService) {}

  @Get()
  @ApiOperation({ summary: 'List all bounties with filters' })
  async findAll(@Query() filters: FilterBountiesDto) {
    return this.bountiesService.findAll(filters);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get bounty by ID' })
  async findOne(@Param('id') id: string) {
    return this.bountiesService.findOne(id);
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Create a new bounty' })
  async create(@Body() dto: CreateBountyDto, @Request() req: any) {
    return this.bountiesService.create(dto, req.user.sub);
  }

  @Put(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Update a bounty' })
  async update(@Param('id') id: string, @Body() dto: Partial<CreateBountyDto>, @Request() req: any) {
    return this.bountiesService.update(id, dto, req.user.sub);
  }

  @Post(':id/claim')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Claim a bounty' })
  async claim(@Param('id') id: string, @Request() req: any) {
    return this.bountiesService.claim(id, req.user.sub);
  }

  @Delete(':id/claim')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Unclaim a bounty' })
  async unclaim(@Param('id') id: string, @Request() req: any) {
    return this.bountiesService.unclaim(id, req.user.sub);
  }

  @Patch(':id/escrow')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Record bounty funding (verified against the escrow contract)' })
  async updateEscrow(@Param('id') id: string, @Body() dto: UpdateEscrowDto, @Request() req: any) {
    return this.bountiesService.updateEscrowTxHash(id, dto.escrowTxHash, req.user.sub);
  }

  @Patch(':id/extend')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Extend bounty duration' })
  async extendBounty(@Param('id') id: string, @Body() dto: { additionalDays: number }, @Request() req: any) {
    return this.bountiesService.extendBounty(id, Number(dto.additionalDays), req.user.sub);
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Delete a bounty (rollback if transaction fails)' })
  async delete(@Param('id') id: string, @Request() req: any) {
    return this.bountiesService.delete(id, req.user.sub);
  }
}
