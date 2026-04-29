import React, { useState, useEffect } from 'react';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { 
  createUserWithEmailAndPassword, 
  signInWithEmailAndPassword, 
  signOut, 
  onAuthStateChanged,
  sendPasswordResetEmail,
  GoogleAuthProvider,
  signInWithPopup
} from 'firebase/auth';
import { doc, setDoc, getDoc, updateDoc, collection, getDocs, query, where, serverTimestamp } from 'firebase/firestore';
import { UserRole, UserProfile, Team } from '../types';
import { cn } from '../lib/utils';
import { LogIn, UserPlus, Mail, Lock, User, Users, Shield, ArrowRight, Loader2 } from 'lucide-react';

interface AuthProps {
  onAuthComplete: (user: UserProfile) => void;
}

export default function Auth({ onAuthComplete }: AuthProps) {
  const [isLogin, setIsLogin] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [teams, setTeams] = useState<Team[]>([]);

  // Form state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole | ''>('');
  const [teamAction, setTeamAction] = useState<'create' | 'join'>('create');
  const [teamName, setTeamName] = useState('');
  const [selectedTeamId, setSelectedTeamId] = useState('');

  useEffect(() => {
    localStorage.setItem('auth_role', role);
  }, [role]);

  useEffect(() => {
    const fetchTeams = async () => {
      try {
        const querySnapshot = await getDocs(collection(db, 'teams'));
        const teamsData = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Team));
        setTeams(teamsData);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'teams');
      }
    };
    fetchTeams();
  }, []);

  const toggleAuthMode = () => {
    setIsLogin(!isLogin);
    setError(null);
  };

  const handleGoogleLogin = async () => {
    setLoading(true);
    setError(null);
    try {
      const provider = new GoogleAuthProvider();
      const userCredential = await signInWithPopup(auth, provider);
      const userId = userCredential.user.uid;
      
      const userDoc = await getDoc(doc(db, 'users', userId));
      if (userDoc.exists()) {
        const existingUser = userDoc.data() as UserProfile;
        await updateDoc(doc(db, 'users', userId), { isLoggedIn: true });
        // Strictly use the registered role, ignoring the UI selection if they are already registered
        onAuthComplete({ id: userDoc.id, ...existingUser, isLoggedIn: true } as UserProfile);
      } else {
        // If first time Google login, we need to create a profile
        if (!role) {
          throw new Error('Please select a role to create your account.');
        }
        const userProfile: UserProfile = {
          id: userId,
          fullName: userCredential.user.displayName || 'Anonymous User',
          email: userCredential.user.email || '',
          role: role,
          status: 'active',
          isLoggedIn: true,
          createdAt: Date.now()
        };
        
        await setDoc(doc(db, 'users', userId), userProfile);
        onAuthComplete(userProfile);
      }
    } catch (err: any) {
      console.error('Google Sign-In Error:', err.message || String(err));
      const errorCode = err.code || '';
      const errorMessage = err.message || '';
      
      if (errorCode === 'auth/network-request-failed') {
        setError('Network error. Please check your internet connection or browser privacy settings (adblockers might block Firebase).');
      } else if (errorCode === 'auth/too-many-requests') {
        setError('Too many failed attempts. Access to this account has been temporarily disabled due to many failed login attempts. You can immediately restore it by resetting your password or you can try again later.');
      } else if (errorCode === 'auth/email-already-in-use' || errorMessage.includes('auth/email-already-in-use')) {
        setError('This email is already registered. Please try logging in instead.');
      } else if (errorCode === 'auth/account-exists-with-different-credential' || errorMessage.includes('auth/account-exists-with-different-credential')) {
        setError('An account already exists with this email but using a different sign-in method. Please use that method to log in.');
      } else {
        setError(errorMessage);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      if (isLogin) {
        const userCredential = await signInWithEmailAndPassword(auth, email, password);
        const userId = userCredential.user.uid;
        const userDoc = await getDoc(doc(db, 'users', userId));
        
        if (userDoc.exists()) {
          const existingUser = userDoc.data() as UserProfile;
          await updateDoc(doc(db, 'users', userId), { isLoggedIn: true });
          // Strictly use the registered role for existing users
          onAuthComplete({ id: userDoc.id, ...existingUser, isLoggedIn: true } as UserProfile);
        } else {
          // If user exists in Auth but not in Firestore, they must select a role to complete profile
          if (!role) throw new Error('Please select a role to complete your profile.');
          const userProfile: UserProfile = {
            id: userId,
            fullName: userCredential.user.displayName || email.split('@')[0],
            email: email,
            role: role as UserRole,
            status: 'active',
            isLoggedIn: true,
            createdAt: Date.now()
          };
          await setDoc(doc(db, 'users', userId), userProfile);
          onAuthComplete(userProfile);
        }
      } else {
        // Sign Up
        if (!role) throw new Error('Please select a role.');
        if (!fullName || !email || !password) throw new Error('Please fill all required fields.');
        if (role === 'Team Leader' && teamAction === 'create' && !teamName) throw new Error('Please enter a team name.');
        if (role === 'Team Leader' && teamAction === 'join' && !selectedTeamId) throw new Error('Please select a team.');
        if (role === 'Designer' && !selectedTeamId) throw new Error('Please select a team.');

        const userCredential = await createUserWithEmailAndPassword(auth, email, password);
        const userId = userCredential.user.uid;

        let finalTeamId = selectedTeamId;

        // Create team if Team Leader and action is create
        if (role === 'Team Leader' && teamAction === 'create') {
          const teamRef = doc(collection(db, 'teams'));
          finalTeamId = teamRef.id;
          await setDoc(teamRef, {
            name: teamName,
            leaderId: userId,
            clientIds: []
          });
        }

        const userProfile: UserProfile = {
          id: userId,
          fullName,
          email,
          role: role as UserRole,
          teamId: finalTeamId,
          status: 'active',
          isLoggedIn: true,
          createdAt: Date.now()
        };

        await setDoc(doc(db, 'users', userId), userProfile);

        onAuthComplete(userProfile);
      }
    } catch (err: any) {
      console.error('Email Auth Error:', err.message || String(err));
      const errorCode = err.code || '';
      const errorMessage = err.message || '';
      
      if (errorCode === 'auth/network-request-failed') {
        setError('Network error. Please check your internet connection or browser privacy settings (adblockers might block Firebase).');
      } else if (errorCode === 'auth/too-many-requests') {
        setError('Too many failed attempts. Access to this account has been temporarily disabled due to many failed login attempts. You can immediately restore it by resetting your password or you can try again later.');
      } else if (errorCode === 'auth/operation-not-allowed') {
        setError('Email/Password authentication is not enabled in the Firebase console.');
      } else if (errorCode === 'auth/email-already-in-use' || errorMessage.includes('auth/email-already-in-use')) {
        setError('This email is already registered. Please try logging in instead.');
      } else if (errorCode === 'auth/account-exists-with-different-credential' || errorMessage.includes('auth/account-exists-with-different-credential')) {
        setError('An account already exists with this email but using a different sign-in method (like Google). Please use that method to log in.');
      } else if (errorCode === 'auth/invalid-credential' || errorCode === 'auth/user-not-found' || errorCode === 'auth/wrong-password' || errorMessage.includes('auth/invalid-credential')) {
        setError('Invalid email or password. Please try again.');
      } else {
        setError(errorMessage);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    if (!email) {
      setError('Please enter your email address first.');
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email);
      alert('Password reset email sent!');
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-4">
      <div className="max-w-md w-full space-y-8 bg-white dark:bg-slate-900 p-8 rounded-2xl shadow-xl border border-slate-200 dark:border-slate-800">
        <div className="text-center">
          <div className="inline-flex p-3 bg-indigo-600 rounded-2xl text-white mb-4">
            <Shield size={32} />
          </div>
          <h2 className="text-3xl font-bold text-slate-900 dark:text-white">
            {isLogin ? 'Welcome Back' : 'Create Account'}
          </h2>
          <p className="mt-2 text-slate-500 dark:text-slate-400">
            {isLogin ? 'Log in to manage your design production' : 'Join the production management platform'}
          </p>
        </div>

        <form className="mt-8 space-y-6" onSubmit={handleSubmit}>
          {error && (
            <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-800 text-red-600 dark:text-red-400 text-sm rounded-lg flex flex-col gap-2">
              <span>{error}</span>
              {error.includes('already registered') && !isLogin && (
                <button 
                  type="button"
                  onClick={toggleAuthMode}
                  className="text-xs font-bold underline text-left hover:text-red-700 dark:hover:text-red-300"
                >
                  Switch to Login
                </button>
              )}
              {error.includes('Invalid email or password') && isLogin && (
                <button 
                  type="button"
                  onClick={toggleAuthMode}
                  className="text-xs font-bold underline text-left hover:text-red-700 dark:hover:text-red-300"
                >
                  Don't have an account? Sign Up
                </button>
              )}
            </div>
          )}

          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest ml-1">
                Category *
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['Designer', 'Team Leader', 'Admin'] as UserRole[]).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRole(r)}
                    className={cn(
                      "py-2 text-[10px] font-bold uppercase tracking-wider rounded-lg border transition-all",
                      role === r 
                        ? "bg-indigo-600 border-indigo-600 text-white" 
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:border-indigo-500"
                    )}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>

            {!isLogin && (
              <>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-slate-900 dark:text-white"
                    placeholder="Full Name"
                  />
                </div>

                {role === 'Team Leader' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setTeamAction('create')}
                        className={cn(
                          "py-2 text-[10px] font-bold uppercase tracking-wider rounded-lg border transition-all",
                          teamAction === 'create' 
                            ? "bg-indigo-600 border-indigo-600 text-white" 
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:border-indigo-500"
                        )}
                      >
                        Create Team
                      </button>
                      <button
                        type="button"
                        onClick={() => setTeamAction('join')}
                        className={cn(
                          "py-2 text-[10px] font-bold uppercase tracking-wider rounded-lg border transition-all",
                          teamAction === 'join' 
                            ? "bg-indigo-600 border-indigo-600 text-white" 
                            : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:border-indigo-500"
                        )}
                      >
                        Join Team
                      </button>
                    </div>

                    {teamAction === 'create' ? (
                      <div className="relative">
                        <Users className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                        <input
                          type="text"
                          required
                          value={teamName}
                          onChange={(e) => setTeamName(e.target.value)}
                          className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-slate-900 dark:text-white"
                          placeholder="Team Name"
                        />
                      </div>
                    ) : (
                      <div className="relative">
                        <Users className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                        <select
                          required
                          value={selectedTeamId}
                          onChange={(e) => setSelectedTeamId(e.target.value)}
                          className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-slate-900 dark:text-white appearance-none"
                        >
                          <option value="">Select Team</option>
                          {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                {role === 'Designer' && (
                  <div className="relative">
                    <Users className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                    <select
                      required
                      value={selectedTeamId}
                      onChange={(e) => setSelectedTeamId(e.target.value)}
                      className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-slate-900 dark:text-white appearance-none"
                    >
                      <option value="">Select Team</option>
                      {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </div>
                )}
              </>
            )}

            <div className="relative">
              <Mail className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-slate-900 dark:text-white"
                placeholder="Email Address"
              />
            </div>

            <div className="relative">
              <Lock className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full pl-10 pr-4 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none text-slate-900 dark:text-white"
                placeholder="Password"
              />
            </div>
          </div>

          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={toggleAuthMode}
              className="text-sm font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
            >
              {isLogin ? 'Need an account?' : 'Already have an account?'}
            </button>
            {isLogin && (
              <button
                type="button"
                onClick={handleForgotPassword}
                className="text-sm font-medium text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
              >
                Forgot password?
              </button>
            )}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 bg-indigo-600 text-white py-3 rounded-xl font-bold hover:bg-indigo-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? (
              <Loader2 className="animate-spin" size={20} />
            ) : (
              <>
                {isLogin ? <LogIn size={20} /> : <UserPlus size={20} />}
                {isLogin ? 'Sign In' : 'Sign Up'}
              </>
            )}
          </button>

          <div className="relative my-6">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-slate-200 dark:border-slate-800"></div>
            </div>
            <div className="relative flex justify-center text-sm">
              <span className="px-2 bg-white dark:bg-slate-900 text-slate-500">Or continue with</span>
            </div>
          </div>

          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 py-3 rounded-xl font-bold hover:bg-slate-50 dark:hover:bg-slate-700 transition-all disabled:opacity-50"
          >
            <img src="https://www.gstatic.com/firebase/anonymous-scan.png" alt="Google" className="w-5 h-5 hidden" />
            <svg className="w-5 h-5" viewBox="0 0 24 24">
              <path
                fill="currentColor"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="currentColor"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="currentColor"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l3.66-2.84z"
              />
              <path
                fill="currentColor"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            Google
          </button>
        </form>
      </div>
    </div>
  );
}
