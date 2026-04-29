import React, { useState, useEffect } from 'react';
import { UserProfile, UserRole, Attendance } from '../types';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { collection, query, where, doc, setDoc, onSnapshot, updateDoc, addDoc, getDocs } from 'firebase/firestore';
import { format } from 'date-fns';
import { Clock, Shield, ToggleLeft, ToggleRight } from 'lucide-react';
import { cn } from '../lib/utils';

interface TagModeManagementProps {
  user: UserProfile | null;
  users: UserProfile[];
}

export default function TagModeManagement({ user, users }: TagModeManagementProps) {
  const [attendance, setAttendance] = useState<Attendance[]>([]);
  const [selectedDate, setSelectedDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [loading, setLoading] = useState(true);

  // List both designers and team leaders as requested
  const staff = users.filter(u => u.role === UserRole.DESIGNER || u.role === UserRole.TEAM_LEADER);

  useEffect(() => {
    const q = query(collection(db, 'attendance'), where('date', '==', selectedDate));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      setAttendance(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Attendance)));
      setLoading(false);
    }, (err) => {
      handleFirestoreError(err, OperationType.LIST, 'attendance');
    });
    return () => unsubscribe();
  }, [selectedDate]);

  const toggleTagMode = async (member: UserProfile) => {
    if (!user) return;
    try {
      const newTagMode = !member.isTagMode;
      await updateDoc(doc(db, 'users', member.id), {
        isTagMode: newTagMode
      });
      
      if (newTagMode) {
        const designers = users.filter(u => u.role === UserRole.DESIGNER && u.id !== member.id);
        const teamLeaders = users.filter(u => u.role === UserRole.TEAM_LEADER && u.teamId === member.teamId && u.id !== member.id);
        
        // Use a Set to ensure unique recipient IDs
        const recipientIds = new Set([...designers.map(d => d.id), ...teamLeaders.map(tl => tl.id)]);
        
        // Notify all Admins - Directly query to ensure universal reach
        const adminQuery = query(collection(db, 'users'), where('role', '==', UserRole.ADMIN));
        const adminSnapshot = await getDocs(adminQuery);
        adminSnapshot.docs.forEach(doc => {
          if (doc.id !== user?.id) recipientIds.add(doc.id);
        });
        
        for (const recipientId of recipientIds) {
          await addDoc(collection(db, 'notifications'), {
            type: 'tag_mode_activated',
            fromUserId: member.id,
            fromUserName: member.fullName,
            toUserId: recipientId,
            status: 'unread',
            createdAt: Date.now(),
            message: `${member.fullName} is now on Tag Mode. Click to view their design log and tag along!`
          });
        }
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `users/${member.id}`);
    }
  };

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Shield className="text-indigo-600" size={24} />
            Tag Mode Management
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Manage designer attendance and presence</p>
        </div>
        <input 
          type="date" 
          value={selectedDate}
          onChange={(e) => setSelectedDate(e.target.value)}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all text-slate-900 dark:text-white"
        />
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {staff.map(member => {
            const record = attendance.find(a => a.userId === member.id);
            const status = record?.status || 'absent';
            const hasLoggedIn = !!record?.loginTime;

            return (
              <div key={member.id} className="bg-white dark:bg-slate-900 rounded-xl shadow-sm border border-slate-200 dark:border-slate-800 p-4 space-y-4 hover:shadow-md transition-shadow">
                <div className="flex justify-between items-start">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-indigo-100 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-bold">
                      {member.fullName.charAt(0)}
                    </div>
                    <div>
                      <h3 className="font-semibold text-slate-900 dark:text-white">{member.fullName}</h3>
                      <div className="flex items-center gap-2">
                        <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                          {member.role === UserRole.TEAM_LEADER ? 'TL' : 'Designer'}
                        </p>
                        {member.teamId && (
                          <p className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                            • {member.teamId}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className={cn(
                    "px-2 py-1 rounded text-[10px] font-bold uppercase tracking-wider",
                    status === 'present' ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" :
                    status === 'half-day' ? "bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400" :
                    "bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400"
                  )}>
                    {status.replace('-', ' ')}
                  </div>
                </div>

                <div className="space-y-2">
                  {record?.loginTime ? (
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <Clock size={14} className="text-indigo-500" />
                      <span>Logged in at {format(record.loginTime, 'hh:mm a')}</span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 text-xs text-slate-400 dark:text-slate-500 italic">
                      <Clock size={14} />
                      <span>No login recorded for this day</span>
                    </div>
                  )}
                  {record?.markedBy && (
                    <p className="text-[9px] text-slate-400 dark:text-slate-600 italic">
                      Manually marked by Admin/TL
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-2 pt-2">
                  <button 
                    onClick={() => toggleTagMode(member)}
                    className={cn(
                      "w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-bold transition-all border",
                      member.isTagMode 
                        ? "bg-indigo-600 text-white border-indigo-600 shadow-lg shadow-indigo-100" 
                        : "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800 hover:bg-indigo-50 dark:hover:bg-indigo-900/20"
                    )}
                  >
                    {member.isTagMode ? <ToggleRight size={20} /> : <ToggleLeft size={20} />}
                    Tag Mode {member.isTagMode ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
            );
          })}
          {staff.length === 0 && (
            <div className="col-span-full py-12 text-center text-slate-500 dark:text-slate-400 italic">
              No designers or team leaders found in the system.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
