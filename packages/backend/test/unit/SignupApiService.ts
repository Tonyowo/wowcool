/*
 * SPDX-FileCopyrightText: syuilo and misskey-project
 * SPDX-License-Identifier: AGPL-3.0-only
 */

import Fastify from 'fastify';
import { afterEach, expect, test, vi } from 'vitest';
import { UserEntityService } from '@/core/entities/UserEntityService.js';
import { SignupApiService } from '@/server/api/SignupApiService.js';

const servers: ReturnType<typeof Fastify>[] = [];
afterEach(async () => {
	for (const server of servers.splice(0)) await server.close();
});

function fixture(emailRequiredForSignup = false) {
	const pending = { id: 'pending', username: 'test', name: '风铃', email: 'test@example.org', password: 'hash' };
	const find = vi.fn().mockResolvedValue(pending);
	const parse = vi.fn().mockReturnValue({ date: new Date() });
	const signup = vi.fn().mockResolvedValue({ account: { id: 'new' }, secret: 'token' });
	const update = vi.fn().mockResolvedValue(undefined);
	const remove = vi.fn().mockResolvedValue(undefined);
	const insertOne = vi.fn().mockResolvedValue(pending);
	const validateEmailForAccount = vi.fn().mockResolvedValue({ available: true });
	const sendAccountEmail = vi.fn();
	const { validateLocalUsername, validatePassword } = new UserEntityService(...[] as unknown as ConstructorParameters<typeof UserEntityService>);
	const unused = { exists: vi.fn().mockResolvedValue(false) };
	const service = new SignupApiService(...[
		{ url: 'https://example.org' }, { emailRequiredForSignup, preservedUsernames: [] }, unused, {}, { findOneBy: find, delete: remove, insertOne }, unused,
		{ findOneBy: vi.fn().mockResolvedValue({ id: 'ticket' }), update },
		{ validateLocalUsername, validatePassword, pack: vi.fn().mockResolvedValue({ id: 'new' }) }, { parse, gen: () => 'pending' }, {},
		{ signupName: () => null, signup }, { signin: () => ({ i: 'token' }) }, { validateEmailForAccount, sendAccountEmail },
		{ set: vi.fn().mockResolvedValue(undefined) },
	] as unknown as ConstructorParameters<typeof SignupApiService>);
	const server = Fastify();
	servers.push(server);
	server.post<{ Body: { code: string } }>('/signup-pending', service.signupPending);
	server.post<{ Body: { username: string; password: string } }>('/signup', service.signup);
	return {
		find, parse, signup, update, remove, validateEmailForAccount, sendAccountEmail, insertOne,
		confirm: (code: string | null = 'private-code') => server.inject({ method: 'POST', url: '/signup-pending', payload: { code } }),
		direct: (payload: Record<string, unknown> = { username: 'test', password: 'password' }) => server.inject({ method: 'POST', url: '/signup', payload }),
	};
}

test.each([
	['test', '', 'INVALID_PASSWORD'],
	['a b', 'password', 'INVALID_USERNAME'],
])('invalid email signup is rejected before email lookup or delivery (%s, %s)', async (username, password, code) => {
	const { direct, validateEmailForAccount, insertOne, sendAccountEmail } = fixture(true);
	const response = await direct({ username, password, emailAddress: 'test@example.org' });
	expect(response.statusCode).toBe(400);
	expect(response.json().message).toBe(code);
	expect(validateEmailForAccount).not.toHaveBeenCalled();
	expect(insertOne).not.toHaveBeenCalled();
	expect(sendAccountEmail).not.toHaveBeenCalled();
});

test('valid email signup still creates a pending account and sends a single verification email', async () => {
	const { direct, signup, insertOne, sendAccountEmail } = fixture(true);
	const response = await direct({ username: 'test', password: 'password', emailAddress: 'test@example.org' });
	expect(response.statusCode).toBe(204);
	expect(signup).not.toHaveBeenCalled();
	expect(insertOne).toHaveBeenCalledOnce();
	expect(sendAccountEmail).toHaveBeenCalledOnce();
	expect(sendAccountEmail).toHaveBeenCalledWith('test@example.org', expect.anything());
});

test('missing, consumed and expired codes do not start account creation', async () => {
	const { confirm, find, parse, signup } = fixture();
	expect((await confirm(null)).statusCode).toBe(400);
	expect((await confirm('')).statusCode).toBe(400);
	expect(find).not.toHaveBeenCalled();
	find.mockResolvedValueOnce(null);
	parse.mockReturnValueOnce({ date: new Date(0) });
	for (let i = 0; i < 2; i++) {
		const response = await confirm();
		expect(response.statusCode).toBe(400);
		expect(response.json().error).toBe('Bad Request');
		expect(response.body).not.toContain('private-code');
	}
	expect(signup).not.toHaveBeenCalled();
});

test('a temporary lookup failure is safe to retry and leaves the invitation intact', async () => {
	const { find, confirm, signup, update, remove } = fixture();
	find.mockRejectedValueOnce(new Error('database failed for private-code'));
	const response = await confirm();
	expect(response.statusCode).toBe(500);
	expect(response.body).not.toContain('private-code');
	expect(signup).not.toHaveBeenCalled();
	expect(update).not.toHaveBeenCalled();
	expect(remove).not.toHaveBeenCalled();
	expect((await confirm()).json()).toEqual({ i: 'token' });
	expect(signup).toHaveBeenCalledWith({ username: 'test', name: '风铃', verifiedEmail: 'test@example.org', passwordHash: 'hash' });
	expect(update).toHaveBeenCalledWith('ticket', { usedById: 'new', usedBy: { id: 'new' }, pendingUserId: null });
	expect(remove).toHaveBeenCalledWith({ id: 'pending' });
});

test.each(['DUPLICATED_USERNAME', 'EMAIL_ALREADY_USED', ' the username is already used'])('pending conflict %s does not reveal account details', async message => {
	const { signup, confirm } = fixture();
	signup.mockRejectedValueOnce(new Error(message));
	const response = await confirm();
	expect(response.statusCode).toBe(400);
	expect(response.json().error).toBe('Bad Request');
	expect(response.body).not.toContain(message);
});

test('failed pending row cleanup does not prompt another registration after account creation', async () => {
	const { confirm, remove, update } = fixture();
	remove.mockRejectedValueOnce(new Error('pending cleanup failed'));
	expect((await confirm()).json()).toEqual({ i: 'token' });
	expect(update).toHaveBeenCalledOnce();
});

test('direct signup returns recognized field errors and hides internal details', async () => {
	const { signup, direct } = fixture();
	expect((await direct({ username: 'test' })).statusCode).toBe(400);
	expect(signup).not.toHaveBeenCalled();
	signup.mockRejectedValueOnce(new Error('database internal detail')).mockRejectedValueOnce(new Error('DUPLICATED_USERNAME'));
	const failure = await direct();
	expect(failure.statusCode).toBe(500);
	expect(failure.body).not.toContain('database internal detail');
	const conflict = await direct();
	expect(conflict.statusCode).toBe(400);
	expect(conflict.json().message).toBe('DUPLICATED_USERNAME');
	expect((await direct()).json()).toEqual({ id: 'new', token: 'token' });
});
