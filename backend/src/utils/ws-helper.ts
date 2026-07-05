import { redisPub } from '../redis';

export async function publishBoardEvent(boardId: string, event: any) {
  try {
    await redisPub.publish(`board:${boardId}:events`, JSON.stringify(event));
  } catch (error) {
    console.error(`Failed to publish board event to board:${boardId}:events:`, error);
  }
}
