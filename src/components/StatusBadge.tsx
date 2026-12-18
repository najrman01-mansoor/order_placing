import React from 'react';
import {
  CheckCircle2,
  Clock,
  AlertCircle,
  Lock,
  Truck,
  PackageCheck,
  Ban,
  XCircle,
  FileCheck2,
} from 'lucide-react';
import { OrderStatus } from '../types';

interface StatusBadgeProps {
  status: OrderStatus;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status }) => {
  const config: Record<
    OrderStatus,
    { icon: React.ReactNode; textClass: string; borderClass: string; bgClass: string }
  > = {
    Submitted: {
      icon: <FileCheck2 className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-sky-800',
      borderClass: 'border-sky-200',
      bgClass: 'bg-sky-50',
    },
    'Under Review': {
      icon: <Clock className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-amber-800',
      borderClass: 'border-amber-200',
      bgClass: 'bg-amber-50',
    },
    Confirmed: {
      icon: <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-emerald-800',
      borderClass: 'border-emerald-200',
      bgClass: 'bg-emerald-50',
    },
    'Production Planned': {
      icon: <Lock className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-indigo-800',
      borderClass: 'border-indigo-200',
      bgClass: 'bg-indigo-50',
    },
    Dispatched: {
      icon: <Truck className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-violet-800',
      borderClass: 'border-violet-200',
      bgClass: 'bg-violet-50',
    },
    Delivered: {
      icon: <PackageCheck className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-emerald-900',
      borderClass: 'border-emerald-300',
      bgClass: 'bg-emerald-50',
    },
    'Cancellation Requested': {
      icon: <AlertCircle className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-orange-800',
      borderClass: 'border-orange-200',
      bgClass: 'bg-orange-50',
    },
    Cancelled: {
      icon: <Ban className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-neutral-700',
      borderClass: 'border-neutral-300',
      bgClass: 'bg-neutral-100',
    },
    Rejected: {
      icon: <XCircle className="w-3.5 h-3.5 shrink-0" />,
      textClass: 'text-[#B91C1C]',
      borderClass: 'border-red-200',
      bgClass: 'bg-red-50',
    },
  };

  const c = config[status] || config.Submitted;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold whitespace-nowrap ${c.textClass} ${c.borderClass} ${c.bgClass}`}
    >
      {c.icon}
      <span>{status}</span>
    </span>
  );
};
