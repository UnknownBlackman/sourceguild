import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, User, Loader2 } from 'lucide-react';
import { Button } from '../components/UIComponents';
import { useWallet } from '../contexts/WalletContext';
import api from '../services/api';
import { GitHubConnection } from '../components/GitHubConnection';

const MotionDiv = motion.div as any;

const fadeUp = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: [0.16, 1, 0.3, 1] } },
};

interface ProfileProps {
  onBack: () => void;
}

const fieldCls =
  'w-full bg-[var(--surface-2)] border border-white/8 rounded-xl px-4 py-2.5 text-sm text-slate-200 ' +
  'placeholder-slate-600 outline-none transition-all ' +
  'focus:border-violet-500/50 focus:ring-2 focus:ring-violet-500/12 disabled:opacity-40';

const FormField: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <div className="space-y-1.5">
    <label className="t-label">{label}</label>
    {children}
    {hint && <p className="t-meta">{hint}</p>}
  </div>
);

export const Profile: React.FC<ProfileProps> = ({ onBack }) => {
  const { user } = useWallet();
  const [formData, setFormData] = useState({ name: '', bio: '', avatar: '' });
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    const fetchProfile = async () => {
      try {
        setIsLoading(true);
        const response = await api.users.getMe();
        const d = response.data;
        setFormData({ name: d.name || '', bio: d.bio || '', avatar: d.avatar || '' });
      } catch (err) {
        console.error('Failed to fetch profile:', err);
      } finally {
        setIsLoading(false);
      }
    };
    if (user.isConnected) fetchProfile();
  }, [user.isConnected]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
    setSuccess(false);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setSelectedFile(file);
      const reader = new FileReader();
      reader.onloadend = () => setFormData(prev => ({ ...prev, avatar: reader.result as string }));
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setError(null);
    setSuccess(false);
    try {
      let data: any = formData;
      if (selectedFile) {
        const form = new FormData();
        form.append('name', formData.name);
        form.append('bio', formData.bio);
        form.append('file', selectedFile);
        data = form;
      }
      await api.users.updateProfile(data);
      setSuccess(true);
      setTimeout(() => onBack(), 1500);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to update profile');
    } finally {
      setIsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-3">
        <Loader2 className="w-8 h-8 text-violet-400 animate-spin" />
        <p className="t-body-sm">Loading profile…</p>
      </div>
    );
  }

  if (!user.isConnected) {
    return (
      <div className="page-wrapper" style={{ maxWidth: '40rem', paddingTop: '4rem' }}>
        <div className="panel flex flex-col items-center text-center py-20">
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center mb-6"
            style={{ background: 'rgb(var(--line-rgb) / 0.04)', border: '1px solid rgb(var(--line-rgb) / 0.08)' }}>
            <User className="w-7 h-7 text-slate-600" />
          </div>
          <h2 className="t-page-title mb-3">Connect Your Wallet</h2>
          <p className="t-body max-w-xs">You need to connect your wallet to view and edit your profile.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page-wrapper" style={{ maxWidth: '40rem' }}>

      <button
        onClick={onBack}
        className="inline-flex items-center gap-2 mb-10 transition-colors hover:text-slate-200"
        style={{ color: 'var(--ink-4)', fontSize: '0.8125rem' }}
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Dashboard
      </button>

      <MotionDiv
        initial="hidden"
        whileInView="show"
        viewport={{ once: true, amount: 0.1 }}
        variants={fadeUp}
        className="panel"
      >

        <div style={{ marginBottom: '2.5rem' }}>
          <h1 className="t-page-title">Edit Profile</h1>
          <p className="t-body mt-1.5">Update your display name, bio, and avatar.</p>
        </div>

        {/* Status banners */}
        {error && (
          <div className="mb-5 p-4 rounded-xl t-body-sm text-red-400"
            style={{ background: 'rgb(var(--danger-rgb) / 0.08)', border: '1px solid rgb(var(--danger-rgb) / 0.18)' }}>
            {error}
          </div>
        )}
        {success && (
          <div className="mb-5 p-4 rounded-xl t-body-sm text-emerald-400"
            style={{ background: 'rgb(var(--ok-rgb) / 0.08)', border: '1px solid rgb(var(--ok-rgb) / 0.18)' }}>
            Profile updated successfully!
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-7">

          {/* Avatar preview */}
          <div className="flex flex-col items-center gap-4 pb-6" style={{ borderBottom: '1px solid rgb(var(--line-rgb) / 0.07)' }}>
            <div
              className="w-24 h-24 rounded-2xl overflow-hidden flex items-center justify-center flex-shrink-0"
              style={{ background: 'var(--surface-3)', border: '2px solid rgb(var(--line-rgb) / 0.08)' }}
            >
              {formData.avatar ? (
                <img src={formData.avatar} alt="Avatar preview" className="w-full h-full object-cover"
                  onError={e => { (e.target as HTMLImageElement).src = ''; }} />
              ) : (
                <User className="w-12 h-12 text-slate-600" />
              )}
            </div>
            <p className="t-meta">Profile Picture Preview</p>
          </div>

          {/* Avatar upload */}
          <FormField label="Profile Picture" hint="Upload an image (max 5MB). It will be compressed if needed.">
            <input
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className={`${fieldCls} file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0
                file:text-xs file:font-semibold file:bg-violet-500/20 file:text-violet-300
                hover:file:bg-violet-500/30 cursor-pointer`}
            />
          </FormField>

          {/* Display name */}
          <FormField label="Display Name" hint="Shown instead of your wallet address">
            <input type="text" name="name" value={formData.name} onChange={handleChange}
              placeholder="Enter your display name" className={fieldCls} />
          </FormField>

          {/* Bio */}
          <FormField label="Bio" hint="A short description about yourself">
            <textarea name="bio" value={formData.bio} onChange={handleChange} rows={4}
              placeholder="Tell us about yourself…" className={`${fieldCls} resize-none`} />
          </FormField>

          <div className="pt-2">
            <Button type="submit" className="w-full" isLoading={isSaving} disabled={isSaving}>
              Save Profile
            </Button>
          </div>

        </form>
      </MotionDiv>

      <GitHubConnection />
    </div>
  );
};
