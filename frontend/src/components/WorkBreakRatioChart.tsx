import React, { useMemo, useState, useEffect } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { UserProfile, TimeEntry, TimeRange, Task } from '../types';
import { format, isAfter, isBefore, startOfDay, endOfDay, subDays, subMonths, subYears } from 'date-fns';
import { collectionGroup, query, onSnapshot, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import TimeRangeDropdown from './TimeRangeDropdown';

interface WorkBreakRatioChartProps {
  users: UserProfile[];
  currentUser: UserProfile | null;
  tasks: Task[];
}

export default function WorkBreakRatioChart({ users, currentUser, tasks }: WorkBreakRatioChartProps) {
  const [timeEntries, setTimeEntries] = useState<TimeEntry[]>([]);
  const [timeRange, setTimeRange] = useState<TimeRange>('Week');
  const [customRange, setCustomRange] = useState<{ start: string; end: string }>({
    start: format(subDays(new Date(), 7), 'yyyy-MM-dd'),
    end: format(new Date(), 'yyyy-MM-dd')
  });

  const [currentTime, setCurrentTime] = useState(Date.now());

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(Date.now()), 10000); // Update every 10 seconds
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!currentUser) return;

    let entriesQuery;
    if (currentUser.role === 'Admin' || currentUser.role === 'Team Leader') {
      entriesQuery = query(collectionGroup(db, 'time_entries'));
    } else {
      entriesQuery = query(collectionGroup(db, 'time_entries'), where('userId', '==', currentUser.id));
    }
    
    const unsubscribe = onSnapshot(entriesQuery, (snapshot) => {
      const entries = snapshot.docs.map(doc => {
        const data = doc.data();
        const startTime = data.startTime?.toMillis ? data.startTime.toMillis() : data.startTime;
        const endTime = data.endTime?.toMillis ? data.endTime.toMillis() : data.endTime;
        
        if (!startTime) return null;

        return {
          id: doc.id,
          ...data,
          startTime,
          endTime,
        } as TimeEntry;
      }).filter((e): e is TimeEntry => e !== null);
      setTimeEntries(entries);
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, 'time_entries_group');
    });

    return () => unsubscribe();
  }, [currentUser]);

  const filteredData = useMemo(() => {
    const now = new Date(currentTime);
    let startDate: Date;

    if (timeRange === 'Custom') {
      startDate = startOfDay(new Date(customRange.start));
    } else {
      switch (timeRange) {
        case 'Day': startDate = startOfDay(now); break;
        case 'Week': startDate = subDays(now, 7); break;
        case 'Month': startDate = subMonths(now, 1); break;
        case 'Year': startDate = subYears(now, 1); break;
        default: startDate = subDays(now, 7);
      }
    }

    const endDate = timeRange === 'Custom' ? endOfDay(new Date(customRange.end)) : endOfDay(now);

    // Filter entries by date and user permissions
    const relevantEntries = timeEntries.filter(entry => {
      const entryTime = entry.startTime;
      const isWithinRange = entryTime >= startDate.getTime() && entryTime <= endDate.getTime();
      
      if (!isWithinRange) return false;

      // Permission check
      if (currentUser?.role === 'Admin') return true;
      if (currentUser?.role === 'Team Leader') {
        const entryUser = users.find(u => u.id === entry.userId);
        return entryUser?.teamId === currentUser.teamId;
      }
      return entry.userId === currentUser?.id;
    });

    // Aggregate by user
    const userStats: Record<string, { work: number; break: number; name: string }> = {};

    // Initialize with all relevant users to show 0 values
    const allowedUsers = users.filter(u => {
      if (currentUser?.role === 'Admin') return true;
      if (currentUser?.role === 'Team Leader') return u.teamId === currentUser.teamId;
      return u.id === currentUser?.id;
    });

    allowedUsers.forEach(u => {
      userStats[u.id] = { 
        work: 0, 
        break: 0, 
        name: u.fullName || u.email || 'Unknown' 
      };
    });

    relevantEntries.forEach(entry => {
      if (!userStats[entry.userId]) return; // Should already be initialized if allowed

      let duration = entry.durationSeconds;
      if (duration === undefined) {
        if (entry.endTime) {
          duration = Math.max(0, Math.floor((entry.endTime - entry.startTime) / 1000));
        } else {
          // Entry is still active
          duration = Math.max(0, Math.floor((currentTime - entry.startTime) / 1000));
        }
      }

      if (entry.type?.toLowerCase() === 'work') {
        userStats[entry.userId].work += duration;
      } else {
        userStats[entry.userId].break += duration;
      }
    });

    // Also include old timeLogs from tasks for backward compatibility and data integrity
    tasks.forEach(task => {
      if (!task.timeLogs || !Array.isArray(task.timeLogs)) return;
      
      task.timeLogs.forEach(log => {
        const startTime = (log.startTime as any).toMillis ? (log.startTime as any).toMillis() : log.startTime;
        if (!startTime) return;

        const isWithinRange = startTime >= startDate.getTime() && startTime <= endDate.getTime();
        if (!isWithinRange) return;

        // Permission check
        let isAllowed = false;
        if (currentUser?.role === 'Admin') isAllowed = true;
        else if (currentUser?.role === 'Team Leader') {
          const taskUser = users.find(u => u.id === task.assigneeId);
          isAllowed = taskUser?.teamId === currentUser.teamId;
        } else {
          isAllowed = task.assigneeId === currentUser?.id;
        }

        if (!isAllowed || !task.assigneeId || !userStats[task.assigneeId]) return;

        let duration = 0;
        if (log.endTime) {
          const endTime = (log.endTime as any).toMillis ? (log.endTime as any).toMillis() : log.endTime;
          duration = Math.max(0, Math.floor((endTime - startTime) / 1000));
        }

        if (log.type?.toLowerCase() === 'work') {
          userStats[task.assigneeId].work += duration;
        } else {
          userStats[task.assigneeId].break += duration;
        }
      });
    });

    return Object.values(userStats).map(stat => ({
      name: stat.name,
      workHours: Number(Math.max(0, stat.work / 3600).toFixed(2)),
      breakHours: Number(Math.max(0, stat.break / 3600).toFixed(2))
    })).sort((a, b) => (b.workHours + b.breakHours) - (a.workHours + a.breakHours));
  }, [timeEntries, timeRange, customRange, users, currentUser, currentTime]);

  return (
    <div className="bg-white dark:bg-slate-900 p-6 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <h3 className="text-sm font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">Work vs Break Ratio (Hours)</h3>
        <div className="flex items-center gap-3">
          {timeRange === 'Custom' && (
            <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1">
              <input 
                type="date" 
                value={customRange.start}
                onChange={(e) => setCustomRange(prev => ({ ...prev, start: e.target.value }))}
                className="text-[10px] bg-transparent border-none focus:ring-0 text-slate-600 dark:text-slate-300"
              />
              <span className="text-slate-400">-</span>
              <input 
                type="date" 
                value={customRange.end}
                onChange={(e) => setCustomRange(prev => ({ ...prev, end: e.target.value }))}
                className="text-[10px] bg-transparent border-none focus:ring-0 text-slate-600 dark:text-slate-300"
              />
            </div>
          )}
          <TimeRangeDropdown value={timeRange} onChange={setTimeRange} />
        </div>
      </div>
      
      <div style={{ height: Math.max(320, filteredData.length * 45) }} className="w-full overflow-x-hidden">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart 
            data={filteredData} 
            layout="vertical" 
            margin={{ left: 10, right: 30, top: 10, bottom: 10 }}
            barCategoryGap="20%"
          >
            <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#E2E8F0" className="dark:stroke-slate-800" />
            <XAxis type="number" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748B' }} />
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
              cursor={{ fill: 'transparent' }}
              contentStyle={{ 
                backgroundColor: 'rgba(255, 255, 255, 0.95)', 
                borderRadius: '12px', 
                border: '1px solid #E2E8F0',
                fontSize: '12px',
                boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)'
              }}
              formatter={(value: number, name: string) => [
                `${value} hrs`, 
                name === 'workHours' ? 'Work' : 'Break'
              ]}
            />
            <Legend verticalAlign="top" align="center" iconType="rect" wrapperStyle={{ paddingBottom: '30px', fontSize: '12px' }} />
            <Bar dataKey="breakHours" name="Break Hours" fill="#F87171" radius={[0, 4, 4, 0]} stackId="a" barSize={20} />
            <Bar dataKey="workHours" name="Work Hours" fill="#6366F1" radius={[0, 4, 4, 0]} stackId="a" barSize={20} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
