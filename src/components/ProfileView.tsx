import React, { useState } from 'react';
import { ArrowLeft, Building2, Phone, Hash, Mail, ShieldCheck, KeyRound, CheckCircle2 } from 'lucide-react';
import { ClientProfile } from '../types';
import { sendPasswordReset } from '../lib/firebase';

interface ProfileViewProps {
  client: ClientProfile;
  onBack: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({ client, onBack }) => {
  const [resetSent, setResetSent] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const handlePasswordReset = async () => {
    setResetError(null);
    try {
      await sendPasswordReset(client.email);
      setResetSent(true);
    } catch (err: unknown) {
      setResetError(err instanceof Error ? err.message : 'Unable to send password reset email.');
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm font-semibold text-neutral-700 hover:text-[#E31E24] transition-colors min-h-[40px]"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Back to Dashboard</span>
      </button>

      <div className="bg-white border border-neutral-200 rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex items-start justify-between gap-4 border-b border-neutral-100 pb-4">
          <div>
            <h2 className="text-xl font-bold text-[#222222]">Registered Client Profile</h2>
            <p className="text-sm text-neutral-600 mt-1">
              Verified hospital &amp; diagnostic centre identity for Shreeji ordering.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{client.status === 'active' ? 'Active Account' : 'Deactivated'}</span>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-sm">
          <div className="p-4 rounded-lg bg-[#F5F5F5] border border-neutral-200 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-500">
              <Building2 className="w-3.5 h-3.5" />
              <span>Hospital / Client Name</span>
            </div>
            <p className="font-bold text-[#222222] text-base">{client.clientName}</p>
          </div>

          <div className="p-4 rounded-lg bg-[#F5F5F5] border border-neutral-200 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-500">
              <Hash className="w-3.5 h-3.5" />
              <span>Client ID</span>
            </div>
            <p className="font-mono font-bold text-[#222222] text-base">{client.clientId}</p>
          </div>

          <div className="p-4 rounded-lg bg-[#F5F5F5] border border-neutral-200 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-500">
              <Phone className="w-3.5 h-3.5" />
              <span>Registered Mobile Number</span>
            </div>
            <p className="font-mono font-bold text-[#222222] text-base">{client.mobileNumber}</p>
          </div>

          <div className="p-4 rounded-lg bg-[#F5F5F5] border border-neutral-200 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-500">
              <Mail className="w-3.5 h-3.5" />
              <span>Registered Login Email</span>
            </div>
            <p className="font-medium text-[#222222] break-all">{client.email}</p>
          </div>
        </div>

        <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
          To preserve regulatory compliance and supply-chain verification, registered hospital name,
          Client ID, and primary mobile number cannot be modified directly. Please contact the
          Shreeji Administrator to request identity updates.
        </div>

        <div className="pt-2 border-t border-neutral-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-xs text-neutral-600">
            Need to update your email login password?
          </div>
          <button
            type="button"
            onClick={handlePasswordReset}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 border border-neutral-300 rounded-lg text-xs font-semibold text-[#222222] hover:bg-neutral-50 transition-colors min-h-[40px]"
          >
            <KeyRound className="w-4 h-4" />
            <span>Send Password Reset Email</span>
          </button>
        </div>

        {resetSent && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>Password reset link sent to {client.email}.</span>
          </div>
        )}
        {resetError && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-[#B91C1C]">
            {resetError}
          </div>
        )}
      </div>
    </div>
  );
};
