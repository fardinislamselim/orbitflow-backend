import type { z } from 'zod';
import type {
  CreateColumnBodyZodSchema,
  ReorderColumnsBodyZodSchema,
  UpdateColumnBodyZodSchema,
} from './column.validation';

export type ICreateColumnPayload = z.infer<typeof CreateColumnBodyZodSchema>;
export type IUpdateColumnPayload = z.infer<typeof UpdateColumnBodyZodSchema>;
export type IReorderColumnsPayload = z.infer<typeof ReorderColumnsBodyZodSchema>;

export interface IDefaultColumn {
  name: string;
  color: string;
}
