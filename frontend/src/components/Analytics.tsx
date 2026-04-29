import React, { useState, useMemo, useEffect } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, 
  PieChart, Pie, Cell, Legend, LineChart, Line, AreaChart, Area
} from 'recharts';
import { Task, CreativeType, TaskStatus, TimeRange, Team, UserProfile, Client, Attendance, UserRole, Project } from '../types';
import { format, subDays, isAfter, isBefore, startOfDay, endOfDay, subMonths, subHours, isSameDay, isSameHour, isSameMonth, startOfYear } from 'date-fns';
import { Clock, Zap, Target, AlertCircle, TrendingUp, Users, Briefcase, Repeat, UserX } from 'lucide-react';
import { db } from '../firebase';
import { collection, query, getDocs } from 'firebase/firestore';
import { cn } from '../lib/utils';
import TimeRangeDropdown from './TimeRangeDropdown';

interface AnalyticsProps {
  tasks: Task[];
  teams: Team[];
  users: UserProfile[];
  clients: Client[];
  projects: Project[];
  attendance: Attendance[];
  filterProjectId?: string | null;
  onFilterClient?: (clientId: string) => void;
}

const PRODUCTION_TYPES = [
  { type: 'Static', color: '#FBBF24', label: 'Static' },
  { type: 'Reel', color: '#3B82F6', label: 'Reel' },
  { type: 'Story', color: '#F472B6', label: 'Story' },
  { type: 'Carousel', color: '#10B981', label: 'Carousel' },
];

export default function Analytics({ tasks, teams, users, clients, projects, attendance, filterProjectId, onFilterClient }: AnalyticsProps) {
  const [timeRange, setTimeRange] = useState<TimeRange>('Month');
  const [selectedTeamId, setSelectedTeamId] = useState<string>('All Teams');
  const [selectedDesignerId, setSelectedDesignerId] = useState<string>('All Designers');
  const [analyticsScope, setAnalyticsScope] = useState<'project' | 'client'>(filterProjectId ? 'project' : 'client');
  const [customRange, setCustomRange] = useState<{ start: string; end: string }>({
    start: format(subDays(new Date(), 30), 'yyyy-MM-dd'),
    end: format(new Date(), 'yyyy-MM-dd')
  });

  const availableDesigners = useMemo(() => {
    if (selectedTeamId === 'All Teams') return users;
    return users.filter(u => u.teamId === selectedTeamId);
  }, [users, selectedTeamId]);

  // Reset designer if not in available list when team changes
  useEffect(() => {
    if (selectedDesignerId !== 'All Designers' && !availableDesigners.find(u => u.id === selectedDesignerId)) {
      setSelectedDesignerId('All Designers');
    }
  }, [selectedTeamId, availableDesigners, selectedDesignerId]);

  const filteredTasks = useMemo(() => {
    const today = new Date();
    let baseTasks = tasks;

    if (filterProjectId && analyticsScope === 'project') {
      baseTasks = baseTasks.filter(t => t.projectId === filterProjectId);
    } else if (filterProjectId && analyticsScope === 'client') {
      // Find the client of this project
      const project = (tasks.find(t => t.projectId === filterProjectId) as any);
      if (project?.clientId) {
        baseTasks = baseTasks.filter(t => t.clientId === project.clientId);
      }
    }

    if (selectedTeamId !== 'All Teams') {
      baseTasks = baseTasks.filter(t => t.teamId === selectedTeamId);
    }

    if (selectedDesignerId !== 'All Designers') {
      baseTasks = baseTasks.filter(t => t.assigneeId === selectedDesignerId);
    }

    let startDate: Date;
    let endDate: Date = endOfDay(today);

    if (timeRange === 'Custom') {
      startDate = startOfDay(new Date(customRange.start));
      endDate = endOfDay(new Date(customRange.end));
    } else {
      switch (timeRange) {
        case 'Day': startDate = startOfDay(today); break;
        case 'Week': startDate = startOfDay(subDays(today, 6)); break;
        case 'Month': startDate = startOfDay(subDays(today, 29)); break;
        case 'Year': startDate = startOfYear(today); break;
        default: startDate = startOfDay(subDays(today, 29));
      }
    }

    const startMs = startDate.getTime();
    const endMs = endDate.getTime();

    return baseTasks.filter(t => {
      // Created in range
      if (t.createdAt >= startMs && t.createdAt <= endMs) return true;
      
      // OR worked on in range
      const hasLogsInRange = (t.timeLogs || []).some(log => 
        (log.startTime >= startMs && log.startTime <= endMs) ||
        (log.endTime && log.endTime >= startMs && log.endTime <= endMs)
      );
      if (hasLogsInRange) return true;

      // OR currently active in range
      const activeStart = (t.activeEntryStartTime as any)?.toMillis ? (t.activeEntryStartTime as any).toMillis() : t.activeEntryStartTime;
      if (activeStart && activeStart >= startMs && activeStart <= endMs) return true;

      return false;
    });
  }, [tasks, timeRange, customRange, selectedTeamId, selectedDesignerId]);

  // 2. Workload: Work vs Break Ratio per Designer/Team Leader
  const userTimeRatioData = useMemo(() => {
    const now = Date.now();
    // Use users list to ensure stability and show all designers in the team
    const designers = users.filter(u => u.role === UserRole.DESIGNER || u.role === UserRole.TEAM_LEADER);
    const targetDesigners = selectedTeamId === 'All Teams' ? designers : designers.filter(u => u.teamId === selectedTeamId);
    
    return targetDesigners.map(u => {
      const userTasks = filteredTasks.filter(t => t.assigneeId === u.id);
      let workSeconds = 0;
      let breakSeconds = 0;

      userTasks.forEach(task => {
        // Add historical logs
        (task.timeLogs || []).forEach(log => {
          const end = log.endTime || (task.status === (log.type === 'work' ? 'Started' : 'Break') ? now : log.startTime);
          const seconds = Math.max(0, (end - log.startTime) / 1000);
          if (log.type === 'work') workSeconds += seconds;
          else breakSeconds += seconds;
        });

        // Add current active session if not already in logs
        if (task.activeEntryStartTime && (task.status === 'Started' || task.status === 'Break')) {
          const startTime = (task.activeEntryStartTime as any).toMillis ? (task.activeEntryStartTime as any).toMillis() : task.activeEntryStartTime;
          const seconds = Math.max(0, (now - startTime) / 1000);
          
          const isAlreadyInLogs = (task.timeLogs || []).some(log => log.startTime === startTime);
          if (!isAlreadyInLogs) {
            if (task.status === 'Started') workSeconds += seconds;
            else if (task.status === 'Break') breakSeconds += seconds;
          }
        }
      });

      return {
        name: u.fullName || u.email || 'Unknown',
        workHours: Math.round(workSeconds / 3600 * 10) / 10,
        breakHours: Math.round(breakSeconds / 3600 * 10) / 10
      };
    }).sort((a, b) => (b.workHours + b.breakHours) - (a.workHours + a.breakHours)).slice(0, 20);
  }, [filteredTasks, users, selectedTeamId]);

  // 3. Status Distribution
  const statusData = useMemo(() => {
    const statuses: TaskStatus[] = ['Not Started', 'Started', 'Break', 'Continue Later', 'Completed', 'Dropped', 'Pending Approval', 'Cancelled', 'Resolved'];
    return statuses.map(status => ({
      name: status,
      count: filteredTasks.filter(t => t.status === status).length
    })).filter(d => d.count > 0);
  }, [filteredTasks]);

  // 4. Client Time Allocation
  const clientTimeData = useMemo(() => {
    const now = Date.now();
    const clientIds = Array.from(new Set(filteredTasks.map(t => t.clientId))).filter(Boolean);
    return clientIds.map(clientId => {
      const clientTasks = filteredTasks.filter(t => t.clientId === clientId);
      const totalSeconds = clientTasks.reduce((acc, task) => {
        let taskSeconds = 0;
        (task.timeLogs || []).forEach(log => {
          const end = log.endTime || (task.status === (log.type === 'work' ? 'Started' : 'Break') ? now : log.startTime);
          taskSeconds += Math.max(0, (end - log.startTime) / 1000);
        });

        // Add current active session
        if (task.activeEntryStartTime && (task.status === 'Started' || task.status === 'Break')) {
          const startTime = (task.activeEntryStartTime as any).toMillis ? (task.activeEntryStartTime as any).toMillis() : task.activeEntryStartTime;
          const isAlreadyInLogs = (task.timeLogs || []).some(log => log.startTime === startTime);
          if (!isAlreadyInLogs) {
            taskSeconds += Math.max(0, (now - startTime) / 1000);
          }
        }

        return acc + taskSeconds;
      }, 0);
      
      const clientName = clients.find(c => c.id === clientId)?.name || 'Unknown Client';

      return {
        name: clientName,
        hours: Math.round(totalSeconds / 3600 * 10) / 10
      };
    }).sort((a, b) => b.hours - a.hours).slice(0, 8);
  }, [filteredTasks, clients]);

  // 5. Trend: Tasks Created Over Time
  const designsTrendData = useMemo(() => {
    const today = new Date();
    if (timeRange === 'Day') {
      return Array.from({ length: 24 }).map((_, i) => {
        const date = subHours(today, 23 - i);
        return {
          name: format(date, 'HH:mm'),
          count: filteredTasks.filter(t => isSameHour(t.createdAt, date)).length,
        };
      });
    }

    const days = timeRange === 'Year' ? 12 : timeRange === 'Month' ? 30 : 7;
    return Array.from({ length: days }).map((_, i) => {
      const date = timeRange === 'Year' ? subMonths(today, i) : subDays(today, i);
      const label = timeRange === 'Year' ? format(date, 'MMM yyyy') : format(date, 'dd/MM');
      return {
        name: label,
        count: filteredTasks.filter(t => (timeRange === 'Year' ? isSameMonth(t.createdAt, date) : isSameDay(t.createdAt, date))).length,
      };
    }).reverse();
  }, [filteredTasks, timeRange]);

  // 6. Designer Performance: Completed Tasks per Designer
  const designerPerformanceData = useMemo(() => {
    const designerIds = Array.from(new Set(filteredTasks.map(t => t.assigneeId))).filter(Boolean);
    return designerIds.map(id => {
      const designerTasks = filteredTasks.filter(t => t.assigneeId === id);
      const completed = designerTasks.filter(t => t.status === 'Completed').length;
      const designer = users.find(u => u.id === id);
      return {
        name: designer?.fullName || designer?.email || 'Unknown',
        completed,
        total: designerTasks.length
      };
    }).sort((a, b) => b.completed - a.completed).slice(0, 10);
  }, [filteredTasks, users]);

  // 7. Top Clients by Changes
  const topClientsWithChanges = useMemo(() => {
    const clientChanges: Record<string, number> = {};
    filteredTasks.forEach(t => {
      if (t.newChange === 'Change' && t.clientId) {
        clientChanges[t.clientId] = (clientChanges[t.clientId] || 0) + 1;
      }
    });

    return Object.entries(clientChanges)
      .map(([id, count]) => ({
        name: clients.find(c => c.id === id)?.name || 'Unknown Client',
        count
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [filteredTasks, clients]);

  // 8. Productivity Score
  const completionRate = useMemo(() => {
    if (filteredTasks.length === 0) return 0;
    const completed = filteredTasks.filter(t => t.status === 'Completed').length;
    return Math.round((completed / filteredTasks.length) * 100);
  }, [filteredTasks]);

  const changesCount = useMemo(() => filteredTasks.filter(t => t.newChange === 'Change').length, [filteredTasks]);
  const avgChanges = useMemo(() => {
    const activeDesignersCount = new Set(filteredTasks.map(t => t.assigneeId)).size || 1;
    return (changesCount / activeDesignersCount).toFixed(1);
  }, [changesCount, filteredTasks]);

  const [selectedClientId, setSelectedClientId] = useState<string>('All Clients');

  // 9. Client Specific Trend
  const clientTrendData = useMemo(() => {
    if (selectedClientId === 'All Clients') return [];
    const clientTasks = filteredTasks.filter(t => t.clientId === selectedClientId);
    const today = new Date();
    
    const days = timeRange === 'Year' ? 12 : timeRange === 'Month' ? 30 : 7;
    return Array.from({ length: days }).map((_, i) => {
      const date = timeRange === 'Year' ? subMonths(today, i) : subDays(today, i);
      const label = timeRange === 'Year' ? format(date, 'MMM yyyy') : format(date, 'dd/MM');
      const dayTasks = clientTasks.filter(t => (timeRange === 'Year' ? isSameMonth(t.createdAt, date) : isSameDay(t.createdAt, date)));
      
      const dataPoint: any = { name: label };
      PRODUCTION_TYPES.forEach(({ type }) => {
        dataPoint[type] = dayTasks.filter(t => t.creativeType === type).length;
      });
      return dataPoint;
    }).reverse();
  }, [filteredTasks, selectedClientId, timeRange]);

  // 10. Team Performance Comparison
  const teamPerformanceData = useMemo(() => {
    if (selectedTeamId !== 'All Teams') return [];
    return teams.map(team => {
      const teamTasks = filteredTasks.filter(t => t.teamId === team.id);
      const completed = teamTasks.filter(t => t.status === 'Completed').length;
      return {
        name: team.name,
        completed,
        total: teamTasks.length,
        efficiency: teamTasks.length > 0 ? Math.round((completed / teamTasks.length) * 100) : 0
      };
    }).sort((a, b) => b.completed - a.completed);
  }, [filteredTasks, teams, selectedTeamId]);

  // 11. Attendance Frequency
  const attendanceStats = useMemo(() => {
    const targetUsers = users.filter(u => u.role === UserRole.DESIGNER || u.role === UserRole.TEAM_LEADER);
    const today = new Date();
    
    let startDate: Date;
    let endDate: Date = endOfDay(today);
    
    if (timeRange === 'Custom') {
      startDate = startOfDay(new Date(customRange.start));
      endDate = endOfDay(new Date(customRange.end));
    } else {
      switch (timeRange) {
        case 'Day': startDate = startOfDay(today); break;
        case 'Week': startDate = startOfDay(subDays(today, 6)); break;
        case 'Month': startDate = startOfDay(subDays(today, 29)); break;
        case 'Year': startDate = startOfYear(today); break;
        default: startDate = startOfDay(subDays(today, 29));
      }
    }

    // Safety check for invalid dates
    if (isNaN(startDate.getTime())) startDate = startOfDay(subDays(today, 30));

    return targetUsers.map(user => {
      const userRecords = attendance.filter(a => a.userId === user.id);
      
      let presentCount = 0;
      let halfDayCount = 0;
      let absentCount = 0;

      // Iterate through each day in the range to count presence and infer absence
      let current = new Date(startDate);
      const userJoinDate = startOfDay(new Date(user.createdAt));

      while (current <= endDate && current <= today) {
        // Skip Sundays (0) if we assume they are off
        if (current.getDay() === 0) {
          current = new Date(current.getTime() + 86400000);
          continue;
        }

        // Only count days after they joined
        if (isBefore(current, userJoinDate)) {
          current = new Date(current.getTime() + 86400000);
          continue;
        }

        const dateStr = format(current, 'yyyy-MM-dd');
        const record = userRecords.find(a => a.date === dateStr);

        if (record) {
          if (record.status === 'present') presentCount++;
          else if (record.status === 'half-day') halfDayCount++;
          else if (record.status === 'absent') absentCount++;
        } else {
          // No record found means they didn't login
          absentCount++;
        }

        current = new Date(current.getTime() + 86400000);
      }
      
      return {
        name: user.fullName || user.email,
        absent: absentCount,
        halfDay: halfDayCount,
        present: presentCount
      };
    }).sort((a, b) => (b.absent + b.halfDay) - (a.absent + a.halfDay)).slice(0, 15);
  }, [attendance, users, timeRange, customRange]);

  // 12. Project Inactivity Analysis
  const projectInactivityData = useMemo(() => {
    const activeProjects = projects.filter(p => p.status === 'active');
    return activeProjects.map(p => {
      const lastActive = p.updatedAt || p.createdAt;
      const inactivityHours = Math.floor((Date.now() - lastActive) / 3600000);
      return {
        name: p.name,
        hours: inactivityHours,
        display: inactivityHours > 24 ? `${Math.floor(inactivityHours / 24)}d` : `${inactivityHours}h`
      };
    }).sort((a, b) => b.hours - a.hours).slice(0, 10);
  }, [projects]);

  return (
    <div className="p-6 space-y-8">
      <div className="flex flex-col lg:flex-row lg:justify-between lg:items-end gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
            {filterProjectId ? (analyticsScope === 'project' ? 'Project Analysis' : 'Client Analysis') : 'Advanced Analytics'}
          </h1>
          <p className="text-slate-500 dark:text-slate-400">Deep dive into efficiency, time allocation, and performance metrics.</p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {filterProjectId && (
            <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
              <button 
                onClick={() => setAnalyticsScope('project')}
                className={cn(
                  "px-4 py-1.5 rounded-lg text-xs font-bold transition-all",
                  analyticsScope === 'project' ? "bg-white dark:bg-slate-700 text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                )}
              >
                Project
              </button>
              <button 
                onClick={() => setAnalyticsScope('client')}
                className={cn(
                  "px-4 py-1.5 rounded-lg text-xs font-bold transition-all",
                  analyticsScope === 'client' ? "bg-white dark:bg-slate-700 text-indigo-600 shadow-sm" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
                )}
              >
                Brand Entirety
              </button>
            </div>
          )}
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Team:</span>
            <select 
              value={selectedTeamId} 
              onChange={(e) => setSelectedTeamId(e.target.value)}
              className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none text-slate-600 dark:text-slate-300"
            >
              <option value="All Teams">All Teams</option>
              {teams.map(team => <option key={team.id} value={team.id}>{team.name}</option>)}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">Designer:</span>
            <select 
              value={selectedDesignerId} 
              onChange={(e) => setSelectedDesignerId(e.target.value)}
              className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-2 py-1.5 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 outline-none text-slate-600 dark:text-slate-300"
            >
              <option value="All Designers">All Designers</option>
              {availableDesigners.map(designer => <option key={designer.id} value={designer.id}>{designer.fullName || designer.email}</option>)}
            </select>
          </div>

          <div className="flex items-center gap-3">
            {timeRange === 'Custom' && (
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
          <TimeRangeDropdown value={timeRange} onChange={setTimeRange} />
        </div>
      </div>
    </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <MetricCard 
          title="Completion Rate" 
          value={`${completionRate}%`} 
          icon={Target} 
          color="text-emerald-600 dark:text-emerald-400" 
          bg="bg-emerald-50 dark:bg-emerald-900/20"
        />
        <MetricCard 
          title="Total Changes" 
          value={changesCount} 
          icon={Repeat} 
          color="text-amber-600 dark:text-amber-400" 
          bg="bg-amber-50 dark:bg-amber-900/20"
        />
        <MetricCard 
          title="Avg. Changes/Designer" 
          value={avgChanges} 
          icon={TrendingUp} 
          color="text-indigo-600 dark:text-indigo-400" 
          bg="bg-indigo-50 dark:bg-indigo-900/20"
        />
        <MetricCard 
          title="Active Designers" 
          value={new Set(filteredTasks.map(t => t.assigneeId)).size} 
          icon={Zap} 
          color="text-amber-600 dark:text-amber-400" 
          bg="bg-amber-50 dark:bg-amber-900/20"
        />
        <MetricCard 
          title="Dropped/Cancelled" 
          value={filteredTasks.filter(t => t.status === 'Dropped' || t.status === 'Cancelled').length} 
          icon={AlertCircle} 
          color="text-red-600 dark:text-red-400" 
          bg="bg-red-50 dark:bg-red-900/20"
        />
        <MetricCard 
          title="Total Clients" 
          value={new Set(filteredTasks.map(t => t.clientId)).size} 
          icon={Briefcase} 
          color="text-slate-600 dark:text-slate-400" 
          bg="bg-slate-50 dark:bg-slate-900/20"
        />
        <MetricCard 
          title="Total Tasks" 
          value={filteredTasks.length} 
          icon={Users} 
          color="text-indigo-600 dark:text-indigo-400" 
          bg="bg-indigo-50 dark:bg-indigo-900/20"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-6">Task Creation Trend</h3>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={designsTrendData}>
                <defs>
                  <linearGradient id="colorCount" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6366F1" stopOpacity={0.3}/>
                    <stop offset="95%" stopColor="#6366F1" stopOpacity={0}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} allowDecimals={false} />
                <Tooltip 
                  contentStyle={{ 
                    backgroundColor: 'var(--tooltip-bg)',
                    borderRadius: '8px', 
                    border: '1px solid var(--tooltip-border)', 
                    boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' 
                  }}
                  itemStyle={{ color: 'var(--tooltip-text)' }}
                />
                <Area type="monotone" dataKey="count" stroke="#6366F1" fillOpacity={1} fill="url(#colorCount)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-1 bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
          <div className="flex justify-between items-center mb-6">
            <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Client Deep Dive</h3>
            <select 
              value={selectedClientId} 
              onChange={(e) => setSelectedClientId(e.target.value)}
              className="text-[10px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 outline-none text-slate-600 dark:text-slate-300"
            >
              <option value="All Clients">Select Client</option>
              {clients.map(client => <option key={client.id} value={client.id}>{client.name}</option>)}
            </select>
          </div>
          {selectedClientId !== 'All Clients' ? (
            <div className="h-80">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={clientTrendData}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: 'var(--chart-axis)' }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: 'var(--chart-axis)' }} allowDecimals={false} />
                  <Tooltip 
                    contentStyle={{ 
                      backgroundColor: 'var(--tooltip-bg)',
                      borderRadius: '8px', 
                      border: '1px solid var(--tooltip-border)', 
                      fontSize: '10px'
                    }}
                  />
                  <Legend verticalAlign="top" height={36} iconType="circle" wrapperStyle={{ fontSize: '10px' }} />
                  {PRODUCTION_TYPES.map(({ type, color, label }) => (
                    <Line 
                      key={type} 
                      type="monotone" 
                      dataKey={type} 
                      stroke={color} 
                      strokeWidth={2} 
                      dot={{ r: 2, fill: color, strokeWidth: 0 }} 
                      name={label}
                    />
                  ))}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="h-80 flex flex-col items-center justify-center text-center space-y-2">
              <Briefcase className="w-8 h-8 text-slate-300 dark:text-slate-700" />
              <p className="text-xs text-slate-400 dark:text-slate-500">Select a client to see their<br/>production intensity trend.</p>
            </div>
          )}
        </div>
      </div>

      {selectedTeamId === 'All Teams' && (
        <div className="bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-6">Team Performance Comparison</h3>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={teamPerformanceData}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} allowDecimals={false} />
                <Tooltip 
                  cursor={{ fill: 'var(--chart-grid)', opacity: 0.4 }}
                  contentStyle={{ 
                    backgroundColor: 'var(--tooltip-bg)',
                    borderRadius: '8px', 
                    border: '1px solid var(--tooltip-border)', 
                  }}
                />
                <Legend verticalAlign="top" height={36} />
                <Bar dataKey="completed" name="Completed" fill="#10B981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="total" name="Total Tasks" fill="#6366F1" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6">
        <div className="bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-6">Work vs Break Ratio (Hours)</h3>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={userTimeRatioData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--chart-grid)" />
                <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} />
                <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} width={120} />
                <Tooltip 
                  cursor={{ fill: 'var(--chart-grid)', opacity: 0.4 }}
                  contentStyle={{ 
                    backgroundColor: 'var(--tooltip-bg)',
                    borderRadius: '8px', 
                    border: '1px solid var(--tooltip-border)', 
                  }}
                />
                <Legend verticalAlign="top" height={36} />
                <Bar dataKey="workHours" name="Work Hours" fill="#6366F1" stackId="a" radius={[0, 0, 0, 0]} />
                <Bar dataKey="breakHours" name="Break Hours" fill="#F87171" stackId="a" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-6">Designer Performance (Completed Tasks)</h3>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={designerPerformanceData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--chart-grid)" />
                <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} allowDecimals={false} />
                <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} width={120} />
                <Tooltip 
                  cursor={{ fill: 'var(--chart-grid)', opacity: 0.4 }}
                  contentStyle={{ 
                    backgroundColor: 'var(--tooltip-bg)',
                    borderRadius: '8px', 
                    border: '1px solid var(--tooltip-border)', 
                    boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' 
                  }}
                  itemStyle={{ color: 'var(--tooltip-text)' }}
                />
                <Bar dataKey="completed" fill="#8B5CF6" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-6">Top Clients by Changes</h3>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topClientsWithChanges} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--chart-grid)" />
                <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} allowDecimals={false} />
                <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} width={120} />
                <Tooltip 
                  cursor={{ fill: 'var(--chart-grid)', opacity: 0.4 }}
                  contentStyle={{ 
                    backgroundColor: 'var(--tooltip-bg)',
                    borderRadius: '8px', 
                    border: '1px solid var(--tooltip-border)', 
                    boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' 
                  }}
                  itemStyle={{ color: 'var(--tooltip-text)' }}
                />
                <Bar dataKey="count" fill="#F59E0B" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1 bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-6">Status Breakdown</h3>
          <div className="space-y-4">
            {statusData.map(item => (
              <div key={item.name} className="space-y-1">
                <div className="flex justify-between text-xs font-medium">
                  <span className="text-slate-600 dark:text-slate-400">{item.name}</span>
                  <span className="text-slate-900 dark:text-white">{item.count}</span>
                </div>
                <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-1.5">
                  <div 
                    className="bg-indigo-500 h-1.5 rounded-full transition-all duration-500" 
                    style={{ width: `${(item.count / filteredTasks.length) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-2 bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-6">Time Spent per Client (Hours)</h3>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={clientTimeData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--chart-grid)" />
                <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} />
                <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} width={120} />
                <Tooltip 
                  cursor={{ fill: 'var(--chart-grid)', opacity: 0.4 }}
                  contentStyle={{ 
                    backgroundColor: 'var(--tooltip-bg)',
                    borderRadius: '8px', 
                    border: '1px solid var(--tooltip-border)', 
                    boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' 
                  }}
                  itemStyle={{ color: 'var(--tooltip-text)' }}
                />
                <Bar dataKey="hours" fill="#10B981" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 mb-6">
            <Clock className="text-amber-500" size={20} />
            <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Project Inactivity (Stale Projects)</h3>
          </div>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={projectInactivityData} layout="vertical">
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--chart-grid)" />
                <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} />
                <YAxis dataKey="name" type="category" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} width={120} />
                <Tooltip 
                  cursor={{ fill: 'var(--chart-grid)', opacity: 0.4 }}
                  contentStyle={{ 
                    backgroundColor: 'var(--tooltip-bg)',
                    borderRadius: '8px', 
                    border: '1px solid var(--tooltip-border)', 
                    boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' 
                  }}
                  itemStyle={{ color: 'var(--tooltip-text)' }}
                  formatter={(value: number) => [`${value} hours inactive`, 'Inactivity']}
                />
                <Bar dataKey="hours" fill="#F59E0B" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2 mb-6">
            <UserX className="text-red-500" size={20} />
            <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Attendance & Leave Frequency</h3>
          </div>
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={attendanceStats}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--chart-grid)" />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} />
              <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--chart-axis)' }} allowDecimals={false} />
              <Tooltip 
                cursor={{ fill: 'var(--chart-grid)', opacity: 0.4 }}
                contentStyle={{ 
                  backgroundColor: 'var(--tooltip-bg)',
                  borderRadius: '8px', 
                  border: '1px solid var(--tooltip-border)', 
                }}
              />
              <Legend verticalAlign="top" height={36} />
              <Bar dataKey="present" name="Present Days" fill="#10B981" radius={[4, 4, 0, 0]} />
              <Bar dataKey="halfDay" name="Half Days" fill="#F59E0B" radius={[4, 4, 0, 0]} />
              <Bar dataKey="absent" name="Absent Days" fill="#EF4444" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  </div>
  );
}

function MetricCard({ title, value, icon: Icon, color, bg }: { title: string; value: string | number; icon: any; color: string; bg: string }) {
  return (
    <div className="bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 flex items-center gap-4">
      <div className={cn("p-3 rounded-lg", bg)}>
        <Icon className={cn("w-6 h-6", color)} />
      </div>
      <div>
        <p className="text-xs font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-wider">{title}</p>
        <p className="text-2xl font-bold text-slate-900 dark:text-white">{value}</p>
      </div>
    </div>
  );
}
