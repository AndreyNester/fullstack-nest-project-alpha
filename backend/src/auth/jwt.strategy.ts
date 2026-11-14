import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';
import type { Request } from 'express';
import type { AuthenticatedUser } from './authenticated-request';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
	constructor() {
		super({
			jwtFromRequest: (request: Request) =>
				request?.headers?.authorization?.replace('Bearer ', '') || null,
			secretOrKey: process.env.JWT_SECRET || 'dev-secret',
		});
	}

	validate(payload: AuthenticatedUser) {
		return payload;
	}
}
