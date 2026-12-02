import { Transform } from 'class-transformer';
import { IsString, Length, ValidateIf } from 'class-validator';

export class UpdateDocumentDto {
	@ValidateIf((_, value) => value !== undefined)
	@Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
	@IsString()
	@Length(1, 160)
	declare title?: string;

	@ValidateIf((_, value) => value !== undefined)
	@IsString()
	declare content?: string;
}
