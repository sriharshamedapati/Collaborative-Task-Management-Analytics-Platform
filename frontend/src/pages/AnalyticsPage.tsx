import { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  PieChart, Pie, Cell, BarChart, Bar, ResponsiveContainer
} from 'recharts';
import api from '../services/api';

const PRIORITY_COLORS = { critical: '#ef4444', high: '#f97316', medium: '#eab308', low: '#6b7280' };

interface AnalyticsSummary {
  period: { startDate: string; endDate: string };
  summary: {
    totalTasksCreated: number;
    totalTasksCompleted: number;
    completionRate: number;
    avgCompletionTimeHours: number;
    overdueTasksCount: number;
    activeMembers: number;
  };
  tasksByPriority: Record<string, number>;
  tasksByStatus: Record<string, number>;
  tasksByMember: { user: { id: string; username: string }; assigned: number; completed: number; avgCompletionTimeHours: number }[];
  completionTrend: { date: string; created: number; completed: number }[];
}

export function AnalyticsPage() {
  const { slug } = useParams<{ slug: string }>();
  const [data, setData] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split('T')[0];
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [sortCol, setSortCol] = useState<string>('assigned');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [workspaceId, setWorkspaceId] = useState('');

  useEffect(() => {
    api.get('/workspaces').then(res => {
      const ws = res.data.data.workspaces.find((w: { slug: string }) => w.slug === slug);
      if (ws) setWorkspaceId(ws.id);
    });
  }, [slug]);

  useEffect(() => {
    if (!workspaceId) return;
    setLoading(true);
    api.get(`/workspaces/${workspaceId}/analytics/summary?startDate=${startDate}&endDate=${endDate}`)
      .then(res => { setData(res.data.data); setLoading(false); })
      .catch(() => setLoading(false));
  }, [workspaceId, startDate, endDate]);

  const handleSort = (col: string) => {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortCol(col); setSortDir('desc'); }
  };

  const sortedMembers = data ? [...data.tasksByMember].sort((a, b) => {
    const av = (a as Record<string, unknown>)[sortCol] as number;
    const bv = (b as Record<string, unknown>)[sortCol] as number;
    return sortDir === 'asc' ? av - bv : bv - av;
  }) : [];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  const priorityData = data ? Object.entries(data.tasksByPriority).map(([name, value]) => ({ name, value })) : [];
  const statusData = data ? Object.entries(data.tasksByStatus).map(([name, value]) => ({ name, value })) : [];

  return (
    <div className="max-w-6xl mx-auto px-4 py-8">
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Analytics</h1>
        <div className="flex items-center gap-3">
          <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
            className="border rounded px-3 py-1.5 text-sm" />
          <span className="text-gray-400">to</span>
          <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)}
            className="border rounded px-3 py-1.5 text-sm" />
        </div>
      </div>

      {data && (
        <>
          {/* Summary Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            {[
              { label: 'Tasks Created', value: data.summary.totalTasksCreated },
              { label: 'Tasks Completed', value: data.summary.totalTasksCompleted },
              { label: 'Completion Rate', value: `${data.summary.completionRate}%` },
              { label: 'Overdue', value: data.summary.overdueTasksCount }
            ].map(({ label, value }) => (
              <div key={label} className="bg-white rounded-xl border p-4">
                <p className="text-sm text-gray-500">{label}</p>
                <p className="text-2xl font-bold text-gray-900 mt-1">{value}</p>
              </div>
            ))}
          </div>

          {/* Completion Trend */}
          <div className="bg-white rounded-xl border p-4 mb-6">
            <h3 className="font-semibold mb-4">Completion Trend</h3>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={data.completionTrend}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip />
                <Legend />
                <Line type="monotone" dataKey="created" stroke="#3b82f6" name="Created" />
                <Line type="monotone" dataKey="completed" stroke="#22c55e" name="Completed" />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
            {/* Tasks by Priority */}
            <div className="bg-white rounded-xl border p-4">
              <h3 className="font-semibold mb-4">Tasks by Priority</h3>
              <ResponsiveContainer width="100%" height={200}>
                <PieChart>
                  <Pie data={priorityData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80}>
                    {priorityData.map(entry => (
                      <Cell key={entry.name} fill={PRIORITY_COLORS[entry.name as keyof typeof PRIORITY_COLORS] || '#6b7280'} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>

            {/* Tasks by Status */}
            <div className="bg-white rounded-xl border p-4">
              <h3 className="font-semibold mb-4">Tasks by Status</h3>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={statusData}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="value" fill="#3b82f6" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Member Performance Table */}
          <div className="bg-white rounded-xl border p-4">
            <h3 className="font-semibold mb-4">Member Performance</h3>
            <table data-testid="member-performance-table" className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  {[
                    { key: 'member', label: 'Member' },
                    { key: 'assigned', label: 'Assigned' },
                    { key: 'completed', label: 'Completed' },
                    { key: 'avgCompletionTimeHours', label: 'Avg Time (hrs)' }
                  ].map(col => (
                    <th
                      key={col.key}
                      onClick={() => col.key !== 'member' && handleSort(col.key)}
                      className={`text-left py-2 px-3 text-gray-500 font-medium ${col.key !== 'member' ? 'cursor-pointer hover:text-gray-900' : ''}`}
                    >
                      {col.label}
                      {sortCol === col.key && (sortDir === 'asc' ? ' ↑' : ' ↓')}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sortedMembers.map(m => (
                  <tr key={m.user.id} className="border-b hover:bg-gray-50">
                    <td className="py-2 px-3 font-medium">{m.user.username}</td>
                    <td className="py-2 px-3">{m.assigned}</td>
                    <td className="py-2 px-3">{m.completed}</td>
                    <td className="py-2 px-3">{m.avgCompletionTimeHours || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
