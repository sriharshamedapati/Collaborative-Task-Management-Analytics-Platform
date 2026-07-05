import { useState, useEffect, useRef, useCallback } from 'react';
import { X, Send } from 'lucide-react';
import { Task, Comment } from '../types';
import api from '../services/api';
import { useWebSocket } from '../hooks/useWebSocket';
import { formatDistanceToNow } from 'date-fns';

interface WorkspaceMember {
  userId: string;
  username: string;
  avatarUrl: string | null;
}

interface TaskDrawerProps {
  taskId: string;
  onClose: () => void;
  onEditingStart: (taskId: string) => void;
  onEditingStop: (taskId: string) => void;
  onCommentAdded?: (comment: Comment) => void;
}

export function TaskDrawer({ taskId, onClose, onEditingStart, onEditingStop, onCommentAdded }: TaskDrawerProps) {
  const [task, setTask] = useState<Task | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [activity, setActivity] = useState<{ id: string; action: string; actor: { username: string } | null; createdAt: string }[]>([]);
  const [newComment, setNewComment] = useState('');
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');

  // @mention state
  const [mentionSearch, setMentionSearch] = useState('');
  const [showMentionDropdown, setShowMentionDropdown] = useState(false);
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [mentionCursorPos, setMentionCursorPos] = useState(0);
  const commentRef = useRef<HTMLTextAreaElement>(null);

  const titleDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const descDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { joinBoard } = useWebSocket();

  // Load task data
  useEffect(() => {
    if (!taskId) return;
    api.get(`/tasks/${taskId}`).then(res => {
      const t = res.data.data.task;
      setTask(t);
      setTitle(t.title);
      setDescription(t.description || '');

      // Pre-load workspace members for mention autocomplete
      // We need the workspaceId: get it via board -> project -> workspace
      // API doesn't give it directly so we use the task's board path
      // We'll fetch via workspaces list + membership lookup triggered lazily
    });
    api.get(`/tasks/${taskId}/comments`).then(res => setComments(res.data.data.comments));
    api.get(`/tasks/${taskId}/activity`).then(res => setActivity(res.data.data.activity));
  }, [taskId]);

  // Subscribe to board WS events for real-time comment updates
  useEffect(() => {
    if (!task?.boardId) return;
    const cleanup = joinBoard(task.boardId, (data: Record<string, unknown>) => {
      if (data.type === 'comment:added') {
        const incoming = data.comment as Comment & { taskId: string };
        if (incoming.taskId === taskId) {
          setComments(prev => {
            // avoid duplicates (own comment already added optimistically)
            if (prev.find(c => c.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
          // Also refresh activity
          api.get(`/tasks/${taskId}/activity`).then(res => setActivity(res.data.data.activity));
        }
      }
      if (data.type === 'comment:edited') {
        const { commentId, content } = data as { commentId: string; content: string };
        setComments(prev => prev.map(c => c.id === commentId ? { ...c, content } : c));
      }
      if (data.type === 'comment:deleted') {
        const { commentId } = data as { commentId: string };
        setComments(prev => prev.filter(c => c.id !== commentId));
      }
    });
    return () => { cleanup?.(); };
  }, [task?.boardId, taskId, joinBoard]);

  // Fetch workspace members for @mention (lazy, once task is loaded)
  useEffect(() => {
    if (!task) return;
    // We resolve the workspace from the stored workspaces in the store
    // For simplicity we call a known endpoint pattern
    // The task response doesn't directly include workspaceId, so we fetch via board
    api.get(`/boards/${task.boardId}/tasks`).catch(() => {});
    // Fetch members via tasks's workspaceId — we get it from the URL
    const pathParts = window.location.pathname.split('/');
    const slugIdx = pathParts.findIndex(p => p === 'workspaces');
    if (slugIdx >= 0 && pathParts[slugIdx + 1]) {
      // Get workspace id by slug via API
      api.get(`/workspaces`).then(res => {
        const wsList = res.data.data?.workspaces || [];
        const slug = pathParts[slugIdx + 1];
        const ws = wsList.find((w: { slug: string }) => w.slug === slug);
        if (ws) {
          api.get(`/workspaces/${ws.id}/members`).then(mRes => {
            setMembers(mRes.data.data?.members || []);
          });
        }
      }).catch(() => {});
    }
  }, [task]);

  const handleTitleFocus = () => onEditingStart(taskId);
  const handleTitleBlur = () => onEditingStop(taskId);

  const handleTitleChange = useCallback((value: string) => {
    setTitle(value);
    if (titleDebounceRef.current) clearTimeout(titleDebounceRef.current);
    titleDebounceRef.current = setTimeout(async () => {
      setSaveStatus('saving');
      try {
        await api.patch(`/tasks/${taskId}`, { title: value });
        setSaveStatus('saved');
        setTimeout(() => setSaveStatus('idle'), 2000);
      } catch {
        setSaveStatus('idle');
      }
    }, 1000);
  }, [taskId]);

  const handleDescriptionChange = useCallback((value: string) => {
    setDescription(value);
    if (descDebounceRef.current) clearTimeout(descDebounceRef.current);
    descDebounceRef.current = setTimeout(async () => {
      setSaveStatus('saving');
      try {
        await api.patch(`/tasks/${taskId}`, { description: value });
        setSaveStatus('saved');
        setTimeout(() => setSaveStatus('idle'), 2000);
      } catch {
        setSaveStatus('idle');
      }
    }, 1000);
  }, [taskId]);

  // Handle @mention detection in the comment box
  const handleCommentChange = (value: string) => {
    setNewComment(value);

    const cursor = commentRef.current?.selectionStart ?? value.length;
    const textUpToCursor = value.slice(0, cursor);
    const atMatch = textUpToCursor.match(/@([a-zA-Z0-9_]*)$/);

    if (atMatch) {
      setMentionSearch(atMatch[1]);
      setMentionCursorPos(cursor - atMatch[0].length);
      setShowMentionDropdown(true);
    } else {
      setShowMentionDropdown(false);
    }
  };

  const filteredMembers = members.filter(m =>
    m.username.toLowerCase().startsWith(mentionSearch.toLowerCase())
  ).slice(0, 6);

  const insertMention = (username: string) => {
    const before = newComment.slice(0, mentionCursorPos);
    const after = newComment.slice(mentionCursorPos + mentionSearch.length + 1); // +1 for '@'
    const inserted = `${before}@${username} ${after}`;
    setNewComment(inserted);
    setShowMentionDropdown(false);
    commentRef.current?.focus();
  };

  const handleAddComment = async () => {
    if (!newComment.trim()) return;
    try {
      const res = await api.post(`/tasks/${taskId}/comments`, { content: newComment, parentId: null });
      const comment = res.data.data.comment;
      setComments(prev => {
        if (prev.find(c => c.id === comment.id)) return prev;
        return [...prev, comment];
      });
      setNewComment('');
      onCommentAdded?.(comment);
      // Refresh activity
      api.get(`/tasks/${taskId}/activity`).then(r => setActivity(r.data.data.activity));
    } catch (err) {
      console.error('Failed to add comment', err);
    }
  };

  if (!task) return null;

  return (
    <div className="fixed inset-y-0 right-0 w-[500px] bg-white shadow-2xl z-50 flex flex-col border-l">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b">
        <div className="flex items-center gap-2">
          <span className={`text-xs px-2 py-1 rounded-full text-white ${
            task.priority === 'critical' ? 'bg-red-500' :
            task.priority === 'high' ? 'bg-orange-500' :
            task.priority === 'medium' ? 'bg-yellow-500' : 'bg-gray-500'
          }`}>{task.priority}</span>
          <span className="text-xs text-gray-500">{task.status.replace(/_/g, ' ')}</span>
        </div>
        <div className="flex items-center gap-2">
          {saveStatus === 'saving' && <span className="text-xs text-gray-400">Saving...</span>}
          {saveStatus === 'saved' && <span className="text-xs text-green-500">Saved</span>}
          <button onClick={onClose} className="p-1 hover:bg-gray-100 rounded">
            <X size={20} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Title */}
        <input
          className="w-full text-lg font-semibold border-0 border-b-2 border-transparent focus:border-blue-500 outline-none pb-1"
          value={title}
          onChange={e => handleTitleChange(e.target.value)}
          onFocus={handleTitleFocus}
          onBlur={handleTitleBlur}
        />

        {/* Description */}
        <div>
          <label className="text-xs font-medium text-gray-500 uppercase tracking-wide">Description</label>
          <textarea
            className="w-full mt-1 p-2 border rounded text-sm resize-none focus:ring-1 focus:ring-blue-500 outline-none"
            rows={4}
            value={description}
            onChange={e => handleDescriptionChange(e.target.value)}
            onFocus={handleTitleFocus}
            onBlur={handleTitleBlur}
            placeholder="Add a description..."
          />
        </div>

        {/* Assignee */}
        {task.assignee && (
          <div>
            <label className="text-xs font-medium text-gray-500 uppercase tracking-wide">Assignee</label>
            <p className="mt-1 text-sm">{task.assignee.username}</p>
          </div>
        )}

        {/* Due Date */}
        {task.dueDate && (
          <div>
            <label className="text-xs font-medium text-gray-500 uppercase tracking-wide">Due Date</label>
            <p className="mt-1 text-sm">{new Date(task.dueDate).toLocaleDateString()}</p>
          </div>
        )}

        {/* Tags */}
        {task.tags.length > 0 && (
          <div>
            <label className="text-xs font-medium text-gray-500 uppercase tracking-wide">Tags</label>
            <div className="flex flex-wrap gap-1 mt-1">
              {task.tags.map(tag => (
                <span key={tag} className="text-xs px-2 py-0.5 bg-gray-100 rounded-full text-gray-600">{tag}</span>
              ))}
            </div>
          </div>
        )}

        {/* Comments */}
        <div>
          <label className="text-xs font-medium text-gray-500 uppercase tracking-wide">
            Comments ({comments.length})
          </label>
          <div className="mt-2 space-y-3">
            {comments.map(c => (
              <div key={c.id} className="flex gap-2">
                <div className="w-7 h-7 rounded-full bg-blue-500 flex items-center justify-center text-white text-xs flex-shrink-0">
                  {c.author.username[0].toUpperCase()}
                </div>
                <div className="flex-1 bg-gray-50 rounded p-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium">{c.author.username}</span>
                    <span className="text-xs text-gray-400">
                      {formatDistanceToNow(new Date(c.createdAt), { addSuffix: true })}
                    </span>
                  </div>
                  <p className="text-sm mt-1">{c.content}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Comment input with @mention dropdown */}
          <div className="mt-3 relative">
            <div className="flex gap-2">
              <textarea
                ref={commentRef}
                value={newComment}
                onChange={e => handleCommentChange(e.target.value)}
                placeholder="Add a comment... (type @ to mention)"
                className="flex-1 border rounded p-2 text-sm resize-none focus:ring-1 focus:ring-blue-500 outline-none"
                rows={2}
                onKeyDown={e => {
                  if (e.key === 'Escape') setShowMentionDropdown(false);
                  if (e.key === 'Enter' && !e.shiftKey && !showMentionDropdown) {
                    e.preventDefault();
                    handleAddComment();
                  }
                }}
              />
              <button
                onClick={handleAddComment}
                className="p-2 bg-blue-600 text-white rounded hover:bg-blue-700 self-end"
              >
                <Send size={16} />
              </button>
            </div>

            {/* @mention autocomplete dropdown */}
            {showMentionDropdown && filteredMembers.length > 0 && (
              <div className="absolute bottom-full left-0 mb-1 w-56 bg-white border rounded-lg shadow-lg z-10 overflow-hidden">
                {filteredMembers.map(member => (
                  <button
                    key={member.userId}
                    type="button"
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm hover:bg-gray-100 text-left"
                    onMouseDown={e => { e.preventDefault(); insertMention(member.username); }}
                  >
                    <div className="w-6 h-6 rounded-full bg-indigo-500 flex items-center justify-center text-white text-xs flex-shrink-0">
                      {member.username[0].toUpperCase()}
                    </div>
                    <span className="font-medium">@{member.username}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Activity Timeline */}
        <div>
          <label className="text-xs font-medium text-gray-500 uppercase tracking-wide">Activity</label>
          <div className="mt-2 space-y-2">
            {activity.map(a => (
              <div key={a.id} className="flex items-start gap-2 text-xs text-gray-500">
                <div className="w-1.5 h-1.5 rounded-full bg-gray-400 mt-1.5 flex-shrink-0" />
                <div>
                  <span className="font-medium">{a.actor?.username || 'System'}</span>
                  {' '}{a.action.replace('.', ' ')}
                  <span className="ml-1 text-gray-400">
                    {formatDistanceToNow(new Date(a.createdAt), { addSuffix: true })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
