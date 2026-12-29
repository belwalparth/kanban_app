import type { KeyboardCoordinateGetter } from '@dnd-kit/core';
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable';

// A board's horizontal arrows mean adjacent columns, regardless of lane heights.
export const boardKeyboardCoordinates = (columnIds: string[]): KeyboardCoordinateGetter => (event, args) => {
  if (!['ArrowLeft', 'ArrowRight'].includes(event.code)) return sortableKeyboardCoordinates(event, args);
  event.preventDefault();
  const { active, over, droppableContainers, droppableRects } = args.context;
  const current = over?.data.current?.columnId ?? active?.data.current?.columnId;
  const index = columnIds.indexOf(current);
  const columnId = columnIds[index + (event.code === 'ArrowRight' ? 1 : -1)];
  if (index < 0 || !columnId) return;
  const containers = droppableContainers.getEnabled().filter(item => item.data.current?.columnId === columnId && item.id !== active?.id);
  const cards = containers.filter(item => item.data.current?.cardId);
  const targets = cards.length ? cards : containers;
  const rects = targets.map(item => droppableRects.get(item.id)).filter(rect => rect !== undefined);
  rects.sort((a, b) => Math.abs(a.top - args.currentCoordinates.y) - Math.abs(b.top - args.currentCoordinates.y));
  const target = rects[0];
  return target ? { x: target.left, y: target.top } : undefined;
};
