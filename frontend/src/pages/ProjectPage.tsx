import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { LayoutGrid } from 'lucide-react';
import { Board } from '../types';
import api from '../services/api';

export function ProjectPage() {
  const { slug, projectId } = useParams<{ slug: string; projectId: string }>();
  const [boards, setBoards] = useState<Board[]>([]);
  const [projectName, setProjectName] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!projectId) return;
    api.get(`/workspaces/${slug}/projects/${projectId}`).then(res => {
      const proj = res.data.data.project;
      setProjectName(proj.name);
      setBoards(proj.boards || []);
      setLoading(false);
    }).catch(() => {
      // Fallback: fetch boards directly
      api.get(`/projects/${projectId}/boards`).then(res => {
        setBoards(res.data.data.boards);
        setLoading(false);
      });
    });
  }, [slug, projectId]);

  if (loading) return <div className="flex items-center justify-center h-64"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" /></div>;

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">{projectName || 'Project'}</h1>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {boards.map(board => (
          <Link
            key={board.id}
            to={`/workspaces/${slug}/projects/${projectId}/boards/${board.id}`}
            className="block p-5 bg-white rounded-xl border hover:shadow-md transition-shadow"
          >
            <div className="flex items-center gap-2">
              <LayoutGrid size={18} className="text-blue-500" />
              <h3 className="font-semibold text-gray-900">{board.name}</h3>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
