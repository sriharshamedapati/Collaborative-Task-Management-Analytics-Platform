import { useState, useEffect, useCallback } from 'react';
import {
  DndContext, DragEndEvent, DragStartEvent, DragOverlay,
  PointerSensor, useSensor, useSensors
} from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Plus } from 'lucide-react';
import { Task, Board } from '../types';
import { TaskCard } from './TaskCard';
import { TaskDrawer } from './TaskDrawer';
import api from '../services/api';
import { useWebSocket } from '../hooks/useWebSocket';
import { useSearchParams } from 'react-router-dom';

interface PresenceUser {
  id: string;
  username: string;
  avatarUrl: string | null;
}

interface KanbanBoardProps {
  boards: Board[];
  projectId: string;
}

function SortableTaskCard({ task, onClick, beingEditedBy }: { task: Task; onClick: (t: Task) => void; beingEditedBy?: string }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  const style = { transform: CSS.Transform.toString(transform), transition };
  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <TaskCard task={task} onClick={onClick} beingEditedBy={beingEditedBy} isDragging={isDragging} />
    </div>
  );
}

/** Circular avatar for a present user */
function PresenceAvatar({ user }: { user: PresenceUser }) {
  return (
    <div
      className="w-7 h-7 rounded-full bg-indigo-500 border-2 border-white flex items-center justify-center text-white text-xs font-semibold -ml-1 first:ml-0"
      title={user.username}
    >
      {user.avatarUrl
        ? <img src={user.avatarUrl} alt={user.username} className="w-full h-full rounded-full object-cover" />
        : user.username[0].toUpperCase()
      }
    </div>
  );
}

export function KanbanBoard({ boards, projectId: _projectId }: KanbanBoardProps) {
  const [tasks, setTasks] = useState<Record<string, Task[]>>({});
  const [activeTask, setActiveTask] = useState<Task | null>(null);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [editingTasks, setEditingTasks] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();

  // Presence: map of userId -> PresenceUser for users currently viewing this board
  const [presentUsers, setPresentUsers] = useState<Map<string, PresenceUser>>(new Map());

  const { joinBoard, sendEditingStart, sendEditingStop } = useWebSocket();

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 8 } }));

  // Load tasks for all boards
  useEffect(() => {
    boards.forEach(async (board) => {
      const res = await api.get(`/boards/${board.id}/tasks`);
      setTasks(prev => ({ ...prev, [board.id]: res.data.data.tasks }));
    });
  }, [boards]);

  // WebSocket subscriptions for each board
  useEffect(() => {
    const cleanups: (() => void)[] = [];
    boards.forEach(board => {
      const cleanup = joinBoard(board.id, (data: Record<string, unknown>) => {
        // ── Task events ────────────────────────────────────────────────
        if (data.type === 'task:created') {
          const newTask = data.task as Task;
          setTasks(prev => ({
            ...prev,
            [newTask.boardId]: [...(prev[newTask.boardId] || []), newTask]
          }));
        }
        if (data.type === 'task:moved') {
          const { taskId, fromBoardId, toBoardId, position } = data as {
            taskId: string; fromBoardId: string; toBoardId: string; position: number
          };
          // Ignore own drag to prevent double-move
          if (activeTask?.id === taskId) return;
          setTasks(prev => {
            const updated = { ...prev };
            const movedTask = (prev[fromBoardId] || []).find(t => t.id === taskId);
            if (!movedTask) return prev;
            updated[fromBoardId] = (updated[fromBoardId] || []).filter(t => t.id !== taskId);
            updated[toBoardId] = [...(updated[toBoardId] || []), { ...movedTask, boardId: toBoardId, position }]
              .sort((a, b) => a.position - b.position);
            return updated;
          });
        }
        if (data.type === 'task:updated') {
          setTasks(prev => {
            const updated = { ...prev };
            Object.keys(updated).forEach(bid => {
              updated[bid] = updated[bid].map(t =>
                t.id === (data.task as Task)?.id ? { ...t, ...(data.task as Partial<Task>) } : t
              );
            });
            return updated;
          });
        }
        if (data.type === 'task:deleted') {
          const { taskId } = data as { taskId: string };
          setTasks(prev => {
            const updated = { ...prev };
            Object.keys(updated).forEach(bid => {
              updated[bid] = updated[bid].filter(t => t.id !== taskId);
            });
            return updated;
          });
        }

        // ── Editing awareness ──────────────────────────────────────────
        if (data.type === 'task:being_edited') {
          const { taskId, by } = data as { taskId: string; by: { username: string } };
          setEditingTasks(prev => ({ ...prev, [taskId]: by.username }));
        }
        if (data.type === 'task:editing_released') {
          const { taskId } = data as { taskId: string };
          setEditingTasks(prev => { const next = { ...prev }; delete next[taskId]; return next; });
        }

        // ── Presence events ───────────────────────────────────────────
        if (data.type === 'user:joined_board') {
          const { user } = data as { user: PresenceUser };
          setPresentUsers(prev => {
            const next = new Map(prev);
            next.set(user.id, user);
            return next;
          });
        }
        if (data.type === 'user:left_board') {
          const { user } = data as { user: { id: string } };
          setPresentUsers(prev => {
            const next = new Map(prev);
            next.delete(user.id);
            return next;
          });
        }
      });
      if (cleanup) cleanups.push(cleanup);
    });
    return () => cleanups.forEach(c => c());
  }, [boards, joinBoard, activeTask]);

  // URL-based drawer
  useEffect(() => {
    const taskId = searchParams.get('task');
    if (taskId) setSelectedTaskId(taskId);
  }, [searchParams]);

  const handleTaskClick = useCallback((task: Task) => {
    setSelectedTaskId(task.id);
    setSearchParams(prev => { const n = new URLSearchParams(prev); n.set('task', task.id); return n; });
  }, [setSearchParams]);

  const handleDragStart = (event: DragStartEvent) => {
    const task = Object.values(tasks).flat().find(t => t.id === event.active.id);
    setActiveTask(task || null);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    const { active, over } = event;
    setActiveTask(null);
    if (!over) return;

    const taskId = String(active.id);
    const targetBoardId = String(over.id);

    const originalTask = Object.values(tasks).flat().find(t => t.id === taskId);
    if (!originalTask || originalTask.boardId === targetBoardId) return;

    const targetTasks = tasks[targetBoardId] || [];
    const newPosition = targetTasks.length > 0
      ? Math.max(...targetTasks.map(t => t.position)) + 65536
      : 65536;

    // Optimistic update
    setTasks(prev => ({
      ...prev,
      [originalTask.boardId]: prev[originalTask.boardId].filter(t => t.id !== taskId),
      [targetBoardId]: [...(prev[targetBoardId] || []), { ...originalTask, boardId: targetBoardId, position: newPosition }]
    }));

    try {
      await api.patch(`/tasks/${taskId}/move`, { boardId: targetBoardId, position: newPosition });
    } catch {
      // Revert on failure
      setTasks(prev => ({
        ...prev,
        [targetBoardId]: prev[targetBoardId].filter(t => t.id !== taskId),
        [originalTask.boardId]: [...(prev[originalTask.boardId] || []), originalTask]
          .sort((a, b) => a.position - b.position)
      }));
      setToast('Failed to move task. Please try again.');
      setTimeout(() => setToast(null), 3000);
    }
  };

  const presenceList = Array.from(presentUsers.values());

  return (
    <div className="relative">
      {/* Toast */}
      {toast && (
        <div className="fixed bottom-4 right-4 bg-red-500 text-white px-4 py-2 rounded shadow-lg z-50">
          {toast}
        </div>
      )}

      {/* ── Presence Bar ──────────────────────────────────────────────── */}
      {presenceList.length > 0 && (
        <div className="flex items-center gap-2 mb-3 px-1">
          <span className="text-xs text-gray-500">Viewing now:</span>
          <div className="flex items-center">
            {presenceList.slice(0, 5).map(u => (
              <PresenceAvatar key={u.id} user={u} />
            ))}
            {presenceList.length > 5 && (
              <div className="w-7 h-7 rounded-full bg-gray-300 border-2 border-white flex items-center justify-center text-xs text-gray-600 -ml-1">
                +{presenceList.length - 5}
              </div>
            )}
          </div>
        </div>
      )}

      <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        <div className="flex gap-4 overflow-x-auto pb-4 min-h-[calc(100vh-200px)]">
          {boards.map(board => {
            const boardTasks = tasks[board.id] || [];
            return (
              <div key={board.id} className="flex-shrink-0 w-72 bg-gray-100 rounded-lg p-3">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-semibold text-sm text-gray-700">{board.name}</h3>
                  <span className="text-xs bg-gray-200 text-gray-600 px-2 py-0.5 rounded-full">
                    {boardTasks.length}
                  </span>
                </div>

                <SortableContext items={boardTasks.map(t => t.id)} strategy={verticalListSortingStrategy}>
                  <div className="space-y-2 min-h-[100px]" id={board.id}>
                    {boardTasks.map(task => (
                      <SortableTaskCard
                        key={task.id}
                        task={task}
                        onClick={handleTaskClick}
                        beingEditedBy={editingTasks[task.id]}
                      />
                    ))}
                  </div>
                </SortableContext>

                <button
                  onClick={() => {/* TODO: add task form */}}
                  className="mt-2 w-full flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 hover:bg-gray-200 rounded p-1.5"
                >
                  <Plus size={14} /> Add task
                </button>
              </div>
            );
          })}
        </div>

        <DragOverlay>
          {activeTask && <TaskCard task={activeTask} onClick={() => {}} />}
        </DragOverlay>
      </DndContext>

      {selectedTaskId && (
        <TaskDrawer
          taskId={selectedTaskId}
          onClose={() => {
            setSelectedTaskId(null);
            setSearchParams(prev => { const n = new URLSearchParams(prev); n.delete('task'); return n; });
          }}
          onEditingStart={sendEditingStart}
          onEditingStop={sendEditingStop}
          onCommentAdded={(comment) => {
            // Refresh comment count in the task card
            setTasks(prev => {
              const updated = { ...prev };
              Object.keys(updated).forEach(bid => {
                updated[bid] = updated[bid].map(t =>
                  t.id === comment.taskId ? { ...t, commentCount: t.commentCount + 1 } : t
                );
              });
              return updated;
            });
          }}
        />
      )}
    </div>
  );
}
