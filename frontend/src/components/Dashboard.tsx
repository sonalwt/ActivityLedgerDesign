import React, { useState, useMemo, useEffect } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, Legend, LineChart, Line, AreaChart, Area } from 'recharts';
import { Task, CreativeType, TimeRange, Team, UserProfile, UserRole, Client, Attendance } from '../types';
import { format, subDays, subWeeks, subMonths, subYears, subHours, isSameDay, isSameHour, isAfter, isBefore, startOfDay, endOfDay, startOfWeek, startOfMonth, startOfYear } from 'date-fns';
import { Building2, User, Calendar as CalendarIcon } from 'lucide-react';
import { cn } from '../lib/utils';
import TimeRangeDropdown from './TimeRangeDropdown';
import WorkBreakRatioChart from './WorkBreakRatioChart';

interface DashboardProps {
  tasks: Task[];
  teams: Team[];
  users: UserProfile[];
  user: UserProfile | null;
  clients: Client[];
  attendance: Attendance[];
  onImageClick: (taskId: string) => void;
}

const getCreativeCount = (t: Task) => {
  if (t.creativeType === 'Carousel' || t.creativeType === 'Reel' || t.creativeType === 'Adapt') {
    return Math.max(1, t.fileCount || 0);
  }
  return 1;
};

const VIDEO_TYPES: CreativeType[] = [
  'Motion Graphics', 'Video Editing', 'AI Video', 'AI Storyboarding', 'Reel Video', 'Production Video', 'Animation Video'
];

export default function Dashboard({ tasks, teams, users, user, clients, attendance, onImageClick }: DashboardProps) {
  const isAdmin = user?.role === UserRole.ADMIN;
  const isTeamLeader = user?.role === UserRole.TEAM_LEADER;
  const isDesigner = user?.role === UserRole.DESIGNER;

  const [globalTimeRange, setGlobalTimeRange] = useState<TimeRange>('Week');
  const [clientTimeRange, setClientTimeRange] = useState<TimeRange>('Week');
  const [designerTimeRange, setDesignerTimeRange] = useState<TimeRange>('Week');
  const [selectedTeamId, setSelectedTeamId] = useState<string>('All Teams');
  const [selectedDesignerId, setSelectedDesignerId] = useState<string>('All Designers');
  
  const [customRange, setCustomRange] = useState<{ start: string; end: string }>({
    start: format(subDays(new Date(), 7), 'yyyy-MM-dd'),
    end: format(new Date(), 'yyyy-MM-dd')
  });

  const today = new Date();
  const currentTime = Date.now();

  const getStartDate = (range: TimeRange) => {
    switch (range) {
      case 'Day': return startOfDay(today);
      case 'Week': return startOfDay(subDays(today, 6));
      case 'Month': return startOfDay(subDays(today, 29));
      case 'Year': return startOfYear(today);
      case 'Custom': return startOfDay(new Date(customRange.start));
      default: return startOfDay(subDays(today, 6));
    }
  };

  const scopedTasks = useMemo(() => {
    let baseTasks = tasks;
    
    if (isTeamLeader) {
      baseTasks = baseTasks.filter(t => t.teamId === user?.teamId || t.assigneeId === user?.id || t.creatorId === user?.id);
    } else if (isDesigner) {
      baseTasks = baseTasks.filter(t => 
        t.assigneeId === user?.id || 
        t.creatorId === user?.id || 
        t.collaboratorIds?.includes(user?.id || '')
      );
    }

    if (selectedTeamId !== 'All Teams') {
      baseTasks = baseTasks.filter(t => t.teamId === selectedTeamId);
    }
    
    if (selectedDesignerId !== 'All Designers') {
      baseTasks = baseTasks.filter(t => t.assigneeId === selectedDesignerId);
    }
    
    return baseTasks;
  }, [tasks, selectedTeamId, selectedDesignerId, isTeamLeader, isDesigner, user]);

  const filteredTasks = useMemo(() => {
    let baseTasks = scopedTasks;

    if (globalTimeRange === 'Custom') {
      const start = startOfDay(new Date(customRange.start));
      const end = endOfDay(new Date(customRange.end));
      baseTasks = baseTasks.filter(t => isAfter(t.createdAt, start) && isBefore(t.createdAt, end));
    } else {
      const startDate = getStartDate(globalTimeRange);
      baseTasks = baseTasks.filter(t => isAfter(t.createdAt, startDate));
    }

    return baseTasks;
  }, [scopedTasks, globalTimeRange, customRange]);

  const completedTasks = useMemo(() => {
    return filteredTasks.filter(t => t.status === 'Completed');
  }, [filteredTasks]);

  const daysInRange = useMemo(() => {
    if (globalTimeRange === 'Day') return 1;
    if (globalTimeRange === 'Week') return 7;
    if (globalTimeRange === 'Month') return 30;
    if (globalTimeRange === 'Year') return 365;
    if (globalTimeRange === 'Custom') {
      const start = new Date(customRange.start);
      const end = new Date(customRange.end);
      const diffTime = Math.abs(end.getTime() - start.getTime());
      return Math.ceil(diffTime / (1000 * 60 * 60 * 24)) || 1;
    }
    return 7;
  }, [globalTimeRange, customRange]);

  const stats = {
    totalCreated: filteredTasks.reduce((acc, t) => acc + getCreativeCount(t), 0),
    completedCount: completedTasks.reduce((acc, t) => acc + getCreativeCount(t), 0),
    staticCount: filteredTasks.filter(t => t.creativeType === 'Static').reduce((acc, t) => acc + getCreativeCount(t), 0),
    reelsCount: filteredTasks.filter(t => t.creativeType === 'Reel').reduce((acc, t) => acc + getCreativeCount(t), 0),
    storiesCount: filteredTasks.filter(t => t.creativeType === 'Story').reduce((acc, t) => acc + getCreativeCount(t), 0),
    carouselCount: filteredTasks.filter(t => t.creativeType === 'Carousel').reduce((acc, t) => acc + getCreativeCount(t), 0),
    adaptCount: filteredTasks.filter(t => t.creativeType === 'Adapt').reduce((acc, t) => acc + getCreativeCount(t), 0),
    videoCount: filteredTasks.filter(t => VIDEO_TYPES.includes(t.creativeType)).reduce((acc, t) => acc + getCreativeCount(t), 0),
    droppedCount: filteredTasks.filter(t => t.status === 'Dropped' || t.status === 'Cancelled').reduce((acc, t) => acc + getCreativeCount(t), 0),
    changesCount: filteredTasks.filter(t => t.newChange === 'Change').reduce((acc, t) => acc + getCreativeCount(t), 0),
    avgChanges: (filteredTasks.filter(t => t.newChange === 'Change').reduce((acc, t) => acc + getCreativeCount(t), 0) / (Array.from(new Set(filteredTasks.map(t => t.assigneeId))).filter(Boolean).length || 1)).toFixed(1),
  };

  const topClientsWithChanges = useMemo(() => {
    const clientChanges: Record<string, number> = {};
    filteredTasks.forEach(t => {
      if (t.newChange === 'Change' && t.clientId) {
        clientChanges[t.clientId] = (clientChanges[t.clientId] || 0) + 1;
      }
    });

    return Object.entries(clientChanges)
      .map(([id, count]) => ({
        id,
        name: clients.find(c => c.id === id)?.name || 'Unknown Client',
        count
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 3);
  }, [filteredTasks, clients]);

  const designsCreatedData = useMemo(() => {
    if (globalTimeRange === 'Day') {
      return Array.from({ length: 24 }).map((_, i) => {
        const date = subHours(today, 23 - i);
        return {
          name: format(date, 'HH:mm'),
          count: scopedTasks.filter(t => isSameHour(t.createdAt, date)).reduce((acc, t) => acc + getCreativeCount(t), 0),
        };
      });
    }

    const days = globalTimeRange === 'Year' ? 12 : globalTimeRange === 'Month' ? 30 : 7;
    return Array.from({ length: days }).map((_, i) => {
      const date = globalTimeRange === 'Year' ? subMonths(today, i) : subDays(today, i);
      const label = globalTimeRange === 'Year' ? format(date, 'MMM yyyy') : format(date, 'dd/MM');
      return {
        name: label,
        count: scopedTasks.filter(t => (globalTimeRange === 'Year' ? format(t.createdAt, 'MMM yyyy') === label : isSameDay(t.createdAt, date))).reduce((acc, t) => acc + getCreativeCount(t), 0),
      };
    }).reverse();
  }, [scopedTasks, globalTimeRange]);

  const designerFilteredTasks = useMemo(() => {
    const startDate = getStartDate(designerTimeRange);
    let baseTasks = scopedTasks.filter(t => isAfter(t.createdAt, startDate));
    
    return baseTasks;
  }, [scopedTasks, designerTimeRange]);

  const designerProductivityData = useMemo(() => {
    const designerIds = Array.from(new Set(designerFilteredTasks.map(t => t.assigneeId))).filter(Boolean);
    return designerIds.map(id => {
      const designer = users.find(u => u.id === id);
      return {
        name: designer?.fullName || designer?.email || 'Unknown',
        count: designerFilteredTasks.filter(t => t.assigneeId === id).reduce((acc, t) => acc + getCreativeCount(t), 0),
      };
    }).sort((a, b) => b.count - a.count);
  }, [designerFilteredTasks, users]);

  const pieData = [
    { name: 'Static', value: stats.staticCount, color: '#FBBF24' },
    { name: 'Reel', value: stats.reelsCount, color: '#3B82F6' },
    { name: 'Story', value: stats.storiesCount, color: '#F472B6' },
    { name: 'Carousel', value: stats.carouselCount, color: '#10B981' },
    { name: 'Adapt', value: stats.adaptCount, color: '#8B5CF6' },
    { name: 'Video Content', value: stats.videoCount, color: '#F87171' },
  ].filter(d => d.value > 0);

  const availableTeams = useMemo(() => {
    if (isAdmin) return teams;
    if (isTeamLeader) return teams.filter(t => t.id === user?.teamId);
    return [];
  }, [teams, isAdmin, isTeamLeader, user]);
  
  const availableDesigners = useMemo(() => {
    let baseUsers = users;
    if (isTeamLeader) {
      baseUsers = users.filter(u => u.teamId === user?.teamId);
    } else if (isDesigner) {
      baseUsers = users.filter(u => u.id === user?.id);
    }

    if (selectedTeamId !== 'All Teams') {
      baseUsers = baseUsers.filter(u => u.teamId === selectedTeamId);
    }
    return baseUsers;
  }, [users, selectedTeamId, isTeamLeader, isDesigner, user]);

  const clientIds = useMemo(() => {
    return Array.from(new Set(scopedTasks.map(t => t.clientId))).filter(Boolean);
  }, [scopedTasks]);

  // Reset designer if not in available list when team changes
  useEffect(() => {
    if (selectedDesignerId !== 'All Designers' && !availableDesigners.some(d => d.id === selectedDesignerId)) {
      setSelectedDesignerId('All Designers');
    }
  }, [selectedTeamId, availableDesigners, selectedDesignerId]);

  return (
    <div className="p-6 space-y-8">
      <div className="flex flex-col lg:flex-row lg:justify-between lg:items-end gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Dashboard</h1>
          <p className="text-slate-500 dark:text-slate-400">Overview of design production and team productivity.</p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {isAdmin && (
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Team:</span>
              <select 
                value={selectedTeamId} 
                onChange={(e) => setSelectedTeamId(e.target.value)}
                className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none text-slate-600 dark:text-slate-300"
              >
                <option value="All Teams">All Teams</option>
                {availableTeams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
              </select>
            </div>
          )}

          {!isDesigner && (
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Designer:</span>
              <select 
                value={selectedDesignerId} 
                onChange={(e) => setSelectedDesignerId(e.target.value)}
                className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none text-slate-600 dark:text-slate-300"
              >
                <option value="All Designers">All Designers</option>
                {availableDesigners.map(designer => (
                  <option key={designer.id} value={designer.id}>
                    {designer.fullName || designer.email}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-center gap-3">
            {globalTimeRange === 'Custom' && (
            <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1 shadow-sm animate-in fade-in slide-in-from-right-2">
              <input 
                type="date" 
                value={customRange.start}
                onChange={(e) => setCustomRange(prev => ({ ...prev, start: e.target.value }))}
                className="text-xs bg-transparent border-none focus:ring-0 text-slate-600 dark:text-slate-300"
              />
              <span className="text-slate-400">-</span>
              <input 
                type="date" 
                value={customRange.end}
                onChange={(e) => setCustomRange(prev => ({ ...prev, end: e.target.value }))}
                className="text-xs bg-transparent border-none focus:ring-0 text-slate-600 dark:text-slate-300"
              />
            </div>
          )}
          <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Time Range:</span>
          <TimeRangeDropdown value={globalTimeRange} onChange={setGlobalTimeRange} />
        </div>
      </div>
    </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-8 gap-6">
        <StatCard title="TOTAL TASKS" value={stats.totalCreated} subtitle={`Last ${globalTimeRange.toLowerCase()}`} />
        <StatCard title="COMPLETED" value={stats.completedCount} subtitle="Finished tasks" color="text-blue-600" />
        <StatCard title="CHANGES" value={stats.changesCount} subtitle="No. of changes" color="text-amber-600" />
        <StatCard title="AVG. CHANGES" value={Number(stats.avgChanges)} subtitle={`Changes per designer (${globalTimeRange})`} color="text-indigo-600" />
        <StatCard title="STATIC" value={stats.staticCount} subtitle="Static creatives" />
        <StatCard title="REELS / VIDEOS" value={stats.reelsCount} subtitle="Video content" />
        <StatCard title="STORY" value={stats.storiesCount} subtitle="Social stories" />
        <StatCard title="CAROUSEL" value={stats.carouselCount} subtitle="Multi-slide posts" />
        <StatCard title="ADAPT" value={stats.adaptCount} subtitle="Adaptation creatives" />
        <StatCard title="DROPPED / CANCELLED" value={stats.droppedCount} subtitle="Task loss" color="text-red-600" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-6">Production Trend</h3>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={designsCreatedData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} allowDecimals={false} />
                <Tooltip 
                  contentStyle={{ 
                    backgroundColor: 'var(--tooltip-bg)', 
                    borderRadius: '12px', 
                    border: '1px solid var(--tooltip-border)', 
                    boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)',
                    backdropFilter: 'blur(4px)'
                  }}
                  itemStyle={{ color: 'var(--tooltip-text)' }}
                />
                <Line 
                  type="monotone" 
                  dataKey="count" 
                  stroke="#94D3D3" 
                  strokeWidth={4}
                  dot={{ r: 4, fill: '#94D3D3', strokeWidth: 0 }}
                  activeDot={{ r: 6, strokeWidth: 0 }}
                  name="Designs Created" 
                  animationDuration={1500}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="space-y-6">
          <div className="bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-6">Top 3 Clients (Changes)</h3>
            <div className="space-y-4">
              {topClientsWithChanges.length > 0 ? topClientsWithChanges.map((client, index) => (
                <div key={client.id} className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-100 dark:border-slate-700">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-bold text-xs">
                      {index + 1}
                    </div>
                    <span className="text-sm font-bold text-slate-700 dark:text-slate-200">{client.name}</span>
                  </div>
                  <div className="flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold">
                    <span className="text-lg">{client.count}</span>
                    <span className="text-[10px] uppercase tracking-wider">Changes</span>
                  </div>
                </div>
              )) : (
                <p className="text-center text-slate-400 dark:text-slate-500 italic py-4">No changes recorded</p>
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-6">Creative Distribution</h3>
            <div className="h-48">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={40}
                    outerRadius={60}
                    paddingAngle={5}
                    dataKey="value"
                  >
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip 
                    contentStyle={{ backgroundColor: 'var(--tooltip-bg, #FFF)', borderRadius: '8px', border: '1px solid var(--tooltip-border, #E2E8F0)' }}
                  />
                  <Legend verticalAlign="bottom" align="center" iconType="circle" wrapperStyle={{ fontSize: '10px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
        <div className="flex justify-between items-center mb-6">
          <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Designer Productivity</h3>
          <div className="flex items-center gap-3">
            <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Filter:</span>
            <TimeRangeDropdown value={designerTimeRange} onChange={setDesignerTimeRange} />
          </div>
        </div>
        <div style={{ height: Math.max(320, designerProductivityData.length * 45) }} className="w-full overflow-x-hidden">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart 
              data={designerProductivityData} 
              layout="vertical"
              margin={{ left: 10, right: 30, top: 10, bottom: 10 }}
              barCategoryGap="20%"
            >
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" className="dark:stroke-slate-800" />
              <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748B' }} allowDecimals={false} />
              <YAxis 
                dataKey="name" 
                type="category" 
                axisLine={false} 
                tickLine={false} 
                tick={{ fontSize: 11, fill: '#64748B', width: 140 }} 
                width={150}
                interval={0}
              />
              <Tooltip 
                contentStyle={{ backgroundColor: 'var(--tooltip-bg, #FFF)', borderRadius: '8px', border: '1px solid var(--tooltip-border, #E2E8F0)' }}
              />
              <Bar dataKey="count" fill="#6366F1" radius={[0, 4, 4, 0]} name="Creatives Produced" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <WorkBreakRatioChart users={users} currentUser={user} tasks={tasks} />

      <div className="space-y-6">
        <div className="flex justify-between items-center">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Clients</h2>
          <div className="flex items-center gap-3">
            {clientTimeRange === 'Custom' && (
              <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1 shadow-sm animate-in fade-in slide-in-from-right-2">
                <input 
                  type="date" 
                  value={customRange.start}
                  onChange={(e) => setCustomRange(prev => ({ ...prev, start: e.target.value }))}
                  className="text-xs bg-transparent border-none focus:ring-0 text-slate-600 dark:text-slate-300"
                />
                <span className="text-slate-400">-</span>
                <input 
                  type="date" 
                  value={customRange.end}
                  onChange={(e) => setCustomRange(prev => ({ ...prev, end: e.target.value }))}
                  className="text-xs bg-transparent border-none focus:ring-0 text-slate-600 dark:text-slate-300"
                />
              </div>
            )}
            <span className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Filter Clients By:</span>
            <TimeRangeDropdown value={clientTimeRange} onChange={setClientTimeRange} />
          </div>
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
          {clientIds.map(clientId => (
            <ClientStats key={clientId} clientId={clientId} tasks={scopedTasks} timeRange={clientTimeRange} customRange={customRange} clients={clients} />
          ))}
          {clientIds.length === 0 && <p className="text-slate-400 dark:text-slate-500 italic text-center py-8 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">No client data available</p>}
        </div>
      </div>
    </div>
  );
}

interface ClientStatsProps {
  clientId: string;
  tasks: Task[];
  timeRange: TimeRange;
  customRange: { start: string; end: string };
  clients: Client[];
}

const PRODUCTION_TYPES: { type: CreativeType; color: string; label: string; badge: string }[] = [
  { type: 'Static', color: '#FBBF24', label: 'Static', badge: 'St' },
  { type: 'Reel', color: '#3B82F6', label: 'Reel', badge: 'Re' },
  { type: 'Story', color: '#F472B6', label: 'Story', badge: 'Sr' },
  { type: 'Carousel', color: '#10B981', label: 'Carousel', badge: 'Ca' },
  { type: 'Adapt', color: '#8B5CF6', label: 'Adapt', badge: 'Ad' },
];

const ClientStats: React.FC<ClientStatsProps> = ({ clientId, tasks, timeRange, customRange, clients }) => {
  const today = new Date();
  const client = clients.find(c => c.id === clientId);
  const clientName = client?.name || 'Unknown Client';
  const getStartDate = (range: TimeRange) => {
    switch (range) {
      case 'Day': return startOfDay(today);
      case 'Week': return startOfDay(subDays(today, 6));
      case 'Month': return startOfDay(subDays(today, 29));
      case 'Year': return startOfYear(today);
      case 'Custom': return startOfDay(new Date(customRange.start));
      default: return startOfDay(subDays(today, 6));
    }
  };

  const clientTasks = useMemo(() => {
    const startDate = getStartDate(timeRange);
    const startMs = startDate.getTime();
    const endMs = timeRange === 'Custom' ? endOfDay(new Date(customRange.end)).getTime() : Infinity;

    return tasks.filter(t => {
      if (t.clientId !== clientId) return false;
      return t.createdAt >= startMs && (endMs === Infinity || t.createdAt <= endMs);
    });
  }, [tasks, clientId, timeRange, customRange]);
  
  const typeCounts = useMemo(() => {
    return clientTasks.reduce((acc, t) => {
      const count = getCreativeCount(t);
      acc[t.creativeType] = (acc[t.creativeType] || 0) + count;
      if (t.status === 'Dropped' || t.status === 'Cancelled') {
        acc['Dropped'] = (acc['Dropped'] || 0) + count;
      }
      return acc;
    }, {} as Record<string, number>);
  }, [clientTasks]);

  const trendData = useMemo(() => {
    if (timeRange === 'Day') {
      return Array.from({ length: 24 }).map((_, i) => {
        const date = subHours(today, 23 - i);
        const hourTasks = clientTasks.filter(t => isSameHour(t.createdAt, date));
        const dataPoint: any = { 
          name: format(date, 'HH:mm'),
          Dropped: hourTasks.filter(t => t.status === 'Dropped' || t.status === 'Cancelled').reduce((acc, t) => acc + getCreativeCount(t), 0)
        };
        PRODUCTION_TYPES.forEach(({ type }) => {
          dataPoint[type] = hourTasks.filter(t => t.creativeType === type && t.status !== 'Dropped' && t.status !== 'Cancelled').reduce((acc, t) => acc + getCreativeCount(t), 0);
        });
        return dataPoint;
      });
    }

    const isYear = timeRange === 'Year';
    const baseDate = timeRange === 'Custom' ? endOfDay(new Date(customRange.end)) : endOfDay(today);
    const days = timeRange === 'Custom' ? Math.max(1, Math.ceil(Math.abs(new Date(customRange.end).getTime() - new Date(customRange.start).getTime()) / (1000 * 60 * 60 * 24))) : isYear ? 12 : timeRange === 'Month' ? 30 : 7;

    return Array.from({ length: days }).map((_, i) => {
      const date = isYear ? subMonths(baseDate, i) : subDays(baseDate, i);
      const label = isYear ? format(date, 'MMM yyyy') : format(date, 'dd/MM');
      const dayTasks = clientTasks.filter(t => (isYear ? format(t.createdAt, 'MMM yyyy') === label : isSameDay(t.createdAt, date)));
      
      const dataPoint: any = { 
        name: label,
        Dropped: dayTasks.filter(t => t.status === 'Dropped' || t.status === 'Cancelled').reduce((acc, t) => acc + getCreativeCount(t), 0)
      };
      PRODUCTION_TYPES.forEach(({ type }) => {
        dataPoint[type] = dayTasks.filter(t => t.creativeType === type && t.status !== 'Dropped' && t.status !== 'Cancelled').reduce((acc, t) => acc + getCreativeCount(t), 0);
      });
      return dataPoint;
    }).reverse();
  }, [clientTasks, timeRange, customRange]);

  const typeColors: Record<string, string> = {
    Static: '#FBBF24',
    Reel: '#3B82F6',
    Story: '#F472B6',
    Carousel: '#10B981',
    Adapt: '#8B5CF6',
    Dropped: '#EF4444',
  };

  return (
    <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 hover:border-indigo-200 dark:hover:border-indigo-900 transition-all bg-white dark:bg-slate-900 shadow-sm hover:shadow-md">
      <div className="flex flex-col lg:flex-row gap-8">
        <div className="lg:w-1/3 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="p-2 bg-indigo-50 dark:bg-indigo-900/20 rounded-lg">
                <Building2 size={20} className="text-indigo-600 dark:text-indigo-400" />
              </div>
              <h4 className="font-bold text-slate-900 dark:text-white text-lg">{clientName}</h4>
            </div>
            <div className="px-2 py-1 bg-slate-100 dark:bg-slate-800 rounded text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
              {timeRange}
            </div>
          </div>
          
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Creatives</p>
              <p className="text-3xl font-bold text-slate-900 dark:text-white">
                {clientTasks.reduce((acc, t) => acc + getCreativeCount(t), 0)}
              </p>
            </div>
            <div className="flex flex-col justify-end">
              <div className="flex flex-wrap gap-1.5">
                {PRODUCTION_TYPES.map(({ type, badge }) => (
                  <div key={type} className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                    {badge}: {typeCounts[type] || 0}
                  </div>
                ))}
                {typeCounts['Dropped'] > 0 && (
                  <div className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-900/40 text-red-600 dark:text-red-400">
                    Dr: {typeCounts['Dropped']}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="flex-1 h-64 relative">
          <div className="absolute top-0 left-0 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Production Intensity</div>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={trendData} margin={{ top: 40, right: 10, left: -20, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} stroke="var(--chart-grid)" />
              <XAxis 
                dataKey="name" 
                axisLine={false} 
                tickLine={false} 
                tick={{ fontSize: 9, fill: 'var(--chart-axis)' }}
                interval={timeRange === 'Month' ? 6 : 0}
              />
              <YAxis 
                axisLine={false} 
                tickLine={false} 
                tick={{ fontSize: 9, fill: 'var(--chart-axis)' }} 
                allowDecimals={false}
                width={30}
              />
              <Tooltip 
                contentStyle={{ 
                  backgroundColor: 'var(--tooltip-bg)', 
                  borderRadius: '12px', 
                  border: '1px solid var(--tooltip-border)', 
                  boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)',
                  backdropFilter: 'blur(4px)',
                  fontSize: '11px'
                }}
                itemStyle={{ color: 'var(--tooltip-text)' }}
              />
              <Legend 
                verticalAlign="top" 
                align="right" 
                iconType="circle" 
                iconSize={8}
                wrapperStyle={{ fontSize: '9px', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.05em', paddingBottom: '15px' }}
              />
              {PRODUCTION_TYPES.map(({ type, color, label }) => (
                <Line 
                  key={type}
                  type="monotone" 
                  dataKey={type} 
                  stroke={color}
                  strokeWidth={2}
                  dot={{ r: 3, fill: color, strokeWidth: 0 }}
                  activeDot={{ r: 5, strokeWidth: 0 }}
                  name={label}
                  animationDuration={1000}
                />
              ))}
              <Line 
                type="monotone" 
                dataKey="Dropped" 
                stroke="#EF4444" 
                strokeWidth={2} 
                strokeDasharray="4 4"
                dot={{ r: 3, fill: '#EF4444', strokeWidth: 0 }}
                name="Dropped / Cancelled" 
                animationDuration={1500}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};

function StatCard({ title, value, subtitle, color }: { title: string; value: number; subtitle: string; color?: string }) {
  return (
    <div className="bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 space-y-2">
      <h3 className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{title}</h3>
      <p className={cn("text-3xl font-bold text-slate-900 dark:text-white", color)}>{value}</p>
      <p className="text-xs text-slate-400 dark:text-slate-500">{subtitle}</p>
    </div>
  );
}
