import { Transform } from 'class-transformer';
import { IsInt, IsString, Length, Max, Min } from 'class-validator';

function parsePaginationValue(value: unknown): unknown {
	return typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
}

export class SearchDocumentsQueryDto {
	@Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
	@IsString()
	@Length(2, 100)
	declare q: string;

	@Transform(({ value }) => parsePaginationValue(value))
	@IsInt()
	@Min(1)
	@Max(50)
	limit = 20;

	@Transform(({ value }) => parsePaginationValue(value))
	@IsInt()
	@Min(0)
	@Max(5000)
	offset = 0;
}
