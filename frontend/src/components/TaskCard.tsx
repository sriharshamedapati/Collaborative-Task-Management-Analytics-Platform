import { Task } from '../types';
import { MessageSquare, Calendar } from 'lucide-react';
import { formatDistanceToNow, isPast, isWithinInterval, addHours } from 'date-fns';

const priorityColors: Record<string, string> = {
  critical: 'bg-red-500',
  high: 'bg-orange-500',
  medium: 'bg-yellow-500',
  low: 'bg-gray-500'
};

interface TaskCardProps {
  task: Task;
  onClick: (task: Task) => void;
  beingEditedBy?: string;
  isDragging?: boolean;
}

export function TaskCard({ task, onClick, beingEditedBy, isDragging }: TaskCardProps) {
  const isOverdue = task.dueDate && isPast(new Date(task.dueDate)) && task.status !== 'done';
  const isDueSoon = task.dueDate && !isOverdue && isWithinInterval(new Date(task.dueDate), {
    start: new Date(),
    end: addHours(new Date(), 24)
  });

  const dueDateColor = isOverdue ? 'text-red-500' : isDueSoon ? 'text-yellow-600' : 'text-gray-400';

  const visibleTags = task.tags.slice(0, 3);
  const extraTags = task.tags.length - 3;

  return (
    <div
      onClick={() => onClick(task)}
      className={`bg-white rounded-lg border border-gray-200 p-3 cursor-pointer hover:shadow-md transition-shadow ${isDragging ? 'opacity-50' : ''}`}
    >
      {beingEditedBy && (
        <p className="text-xs text-blue-500 mb-1 italic">{beingEditedBy} is editing...</p>
      )}

      <div className="flex items-start justify-between gap-2 mb-2">
        <p data-testid="task-title" className="text-sm font-medium text-gray-800 flex-1 line-clamp-2">
          {task.title}
        </p>
        <span className={`flex-shrink-0 w-2 h-2 rounded-full mt-1 ${priorityColors[task.priority]}`} title={task.priority} />
      </div>

      <div className="flex items-center gap-1 mb-2 flex-wrap">
        <span className={`text-xs px-2 py-0.5 rounded-full text-white ${priorityColors[task.priority]}`}>
          {task.priority}
        </span>
        {visibleTags.map(tag => (
          <span key={tag} className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">{tag}</span>
        ))}
        {extraTags > 0 && (
          <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">+{extraTags}</span>
        )}
      </div>

      <div className="flex items-center justify-between mt-2">
        <div className="flex items-center gap-2">
          {task.dueDate && (
            <div className={`flex items-center gap-1 text-xs ${dueDateColor}`}>
              <Calendar size={12} />
              <span>{formatDistanceToNow(new Date(task.dueDate), { addSuffix: true })}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 text-xs text-gray-400" data-testid="comment-count">
            <MessageSquare size={12} />
            <span>{task.commentCount}</span>
          </div>

          {task.assignee && (
            <div
              className="w-7 h-7 rounded-full bg-blue-500 flex items-center justify-center text-white text-xs font-bold flex-shrink-0"
              title={task.assignee.username}
            >
              {task.assignee.username[0].toUpperCase()}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
