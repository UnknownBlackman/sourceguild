import { Controller, Get, Post, UseGuards, Req, Res } from '@nestjs/common';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Post('login')
  async login(@Req() req, @Res() res) {
    // GitHub OAuth callback handler will be implemented in Part B
    res.json({ message: 'Login endpoint - OAuth flow to be configured' });
  }

  @Get('me')
  async getCurrentUser(@Req() req) {
    // Protected route - JWT validation to be configured
    return { message: 'Current user - Auth guard to be configured' };
  }

  @Post('logout')
  async logout(@Res() res) {
    res.json({ message: 'Logged out' });
  }
}
