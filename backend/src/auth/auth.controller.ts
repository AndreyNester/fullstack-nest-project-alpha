import { Body, Controller, Delete, Get, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AuthService } from './auth.service';
import type { AuthenticatedRequest } from './authenticated-request';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { DeleteAccountDto } from './dto/delete-account.dto';

@Controller('auth')
export class AuthController {
	constructor(private readonly authService: AuthService) {}

	@Post('login')
	@HttpCode(200)
	login(@Body() dto: LoginDto) {
		return this.authService.login(dto);
	}

	@UseGuards(AuthGuard('jwt'))
	@Get('me')
	me(@Req() request: AuthenticatedRequest) {
		return this.authService.me(request.user.sub);
	}

	@Post('register')
	@HttpCode(201)
	register(@Body() dto: RegisterDto) {
		return this.authService.createUser(dto);
	}

	@UseGuards(AuthGuard('jwt'))
	@Delete('me')
	@HttpCode(200)
	deleteAccount(@Req() request: AuthenticatedRequest, @Body() dto: DeleteAccountDto) {
		return this.authService.deleteAccount(request.user.sub, dto);
	}
}
