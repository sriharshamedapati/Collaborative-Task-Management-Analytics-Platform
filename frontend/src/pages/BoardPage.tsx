import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { KanbanBoard } from '../components/KanbanBoard';
import { Board } from '../types';
import api from '../services/api';

export function BoardPage() {
  const { boardId, projectId } = useParams<{ boardId: string; projectId: string; slug: string }>();
  const [boards, setBoards] = useState<Board[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!projectId) return;
    api.get(`/projects/${projectId}/boards`).then(res => {
      setBoards(res.data.data.boards);
      setLoading(false);
    });
  }, [projectId]);

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  return (
    <div className="p-6">
      <KanbanBoard boards={boards} projectId={projectId || ''} />
    </div>
  );
}
