import httpStatus from 'http-status';
import { ERROR_CODES, MESSAGES } from '@/app/constants';
import prisma from '@/app/lib/prisma';
import AppError from '@/app/utils/AppError';
import type { Prisma } from '@/generated/prisma/client';
import type {
  ICreateColumnPayload,
  IDefaultColumn,
  IReorderColumnsPayload,
  IUpdateColumnPayload,
} from './column.interface';

// same order as the Kanban flow in the project doc
const DEFAULT_COLUMNS: IDefaultColumn[] = [
  { name: 'Backlog', color: '#94a3b8' },
  { name: 'To Do', color: '#3b82f6' },
  { name: 'In Progress', color: '#f59e0b' },
  { name: 'Internal Review', color: '#8b5cf6' },
  { name: 'Client Review', color: '#ec4899' },
  { name: 'Done', color: '#22c55e' },
];

const columnSelect = {
  id: true,
  projectId: true,
  name: true,
  color: true,
  position: true,
  isDefault: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.ProjectColumnSelect;

const notFound = () => new AppError(httpStatus.NOT_FOUND, MESSAGES.COMMON.NOT_FOUND, ERROR_CODES.NOT_FOUND);

const invalidField = (field: string, issue: string, statusCode: number = httpStatus.BAD_REQUEST) =>
  new AppError(statusCode, MESSAGES.COMMON.VALIDATION_FAILED, ERROR_CODES.VALIDATION_ERROR, [{ field, issue }]);

const findActiveProject = (organizationId: string, projectId: string) =>
  prisma.project.findFirst({
    where: { id: projectId, organizationId, deletedAt: null },
    select: { id: true },
  });

// called inside the project create transaction
const createDefaultColumns = (tx: Prisma.TransactionClient, organizationId: string, projectId: string) => {
  return tx.projectColumn.createMany({
    data: DEFAULT_COLUMNS.map((column, index) => ({
      organizationId,
      projectId,
      name: column.name,
      color: column.color,
      position: index,
      isDefault: true,
    })),
  });
};

const getColumns = async (organizationId: string, projectId: string) => {
  const project = await findActiveProject(organizationId, projectId);
  if (!project) throw notFound();

  const columns = await prisma.projectColumn.findMany({
    where: { projectId, organizationId },
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    select: { ...columnSelect, _count: { select: { tasks: { where: { deletedAt: null } } } } },
  });

  return columns.map(({ _count, ...column }) => ({ ...column, taskCount: _count.tasks }));
};

const createColumn = async (organizationId: string, projectId: string, payload: ICreateColumnPayload) => {
  const project = await findActiveProject(organizationId, projectId);
  if (!project) throw notFound();

  const last = await prisma.projectColumn.aggregate({
    where: { projectId },
    _max: { position: true },
  });

  // a duplicate name in the same project hits the unique index and comes back as 409
  return prisma.projectColumn.create({
    data: {
      organizationId,
      projectId,
      name: payload.name,
      color: payload.color,
      position: (last._max.position ?? -1) + 1,
    },
    select: columnSelect,
  });
};

const updateColumn = async (organizationId: string, columnId: string, payload: IUpdateColumnPayload) => {
  if (!Object.keys(payload).length) {
    throw invalidField('body', 'provide at least one field to update');
  }

  const column = await prisma.projectColumn.findFirst({
    where: { id: columnId, organizationId, project: { deletedAt: null } },
    select: { id: true },
  });
  if (!column) throw notFound();

  return prisma.projectColumn.update({
    where: { id: columnId },
    data: {
      ...(payload.name !== undefined && { name: payload.name }),
      ...(payload.color !== undefined && { color: payload.color }),
    },
    select: columnSelect,
  });
};

// the client sends every column id in the new order, so a stale board can't drop one
const reorderColumns = async (organizationId: string, projectId: string, payload: IReorderColumnsPayload) => {
  const project = await findActiveProject(organizationId, projectId);
  if (!project) throw notFound();

  return prisma.$transaction(async (tx) => {
    const current = await tx.projectColumn.findMany({ where: { projectId }, select: { id: true } });
    const currentIds = new Set(current.map((column) => column.id));

    const sameSet =
      payload.columnIds.length === currentIds.size && payload.columnIds.every((id) => currentIds.has(id));
    if (!sameSet) {
      throw invalidField('columnIds', 'send every column of this project exactly once');
    }

    await Promise.all(
      payload.columnIds.map((id, position) => tx.projectColumn.update({ where: { id }, data: { position } }))
    );

    return tx.projectColumn.findMany({
      where: { projectId },
      orderBy: { position: 'asc' },
      select: columnSelect,
    });
  });
};

const deleteColumn = async (organizationId: string, columnId: string) => {
  const column = await prisma.projectColumn.findFirst({
    where: { id: columnId, organizationId, project: { deletedAt: null } },
    select: { id: true, projectId: true, position: true },
  });
  if (!column) throw notFound();

  return prisma.$transaction(async (tx) => {
    // archived tasks still point at the column, so they count too
    const taskCount = await tx.task.count({ where: { columnId } });
    if (taskCount > 0) {
      throw invalidField('columnId', `move the ${taskCount} task(s) out of this column first`, httpStatus.CONFLICT);
    }

    await tx.projectColumn.delete({ where: { id: columnId } });

    // close the gap so positions stay 0..n-1
    await tx.projectColumn.updateMany({
      where: { projectId: column.projectId, position: { gt: column.position } },
      data: { position: { decrement: 1 } },
    });

    return { id: columnId };
  });
};

export const ColumnServices = {
  createDefaultColumns,
  getColumns,
  createColumn,
  updateColumn,
  reorderColumns,
  deleteColumn,
};
