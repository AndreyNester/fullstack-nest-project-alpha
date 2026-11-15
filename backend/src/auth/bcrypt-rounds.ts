export function getBcryptRounds(): number {
	const rounds = Number(process.env.BCRYPT_ROUNDS ?? 12);
	if (!Number.isInteger(rounds) || rounds < 4 || rounds > 31) {
		throw new Error('BCRYPT_ROUNDS must be an integer between 4 and 31');
	}
	return rounds;
}
