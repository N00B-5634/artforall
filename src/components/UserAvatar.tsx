/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";

interface UserAvatarProps {
  name: string;
  avatarUrl?: string;
  size?: "sm" | "md" | "lg" | "xl";
}

const COLORS = [
  "bg-blue-600",
  "bg-rose-600",
  "bg-amber-600",
  "bg-emerald-600",
  "bg-sky-600",
  "bg-orange-600",
  "bg-teal-600",
  "bg-indigo-600"
];

function getColorClass(name: string): string {
  let sum = 0;
  for (let i = 0; i < name.length; i++) sum += name.charCodeAt(i);
  return COLORS[sum % COLORS.length];
}

function getInitials(name: string): string {
  const parts = (name || "A").trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || "A").slice(0, 2).toUpperCase();
}

const SIZE_MAP = {
  sm: "w-8 h-8 text-xs",
  md: "w-10 h-10 text-sm",
  lg: "w-14 h-14 text-lg",
  xl: "w-20 h-20 text-2xl"
};

export default function UserAvatar({ name, avatarUrl, size = "md" }: UserAvatarProps) {
  const [imgError, setImgError] = React.useState(false);

  if (avatarUrl && !imgError) {
    return (
      <img
        src={avatarUrl}
        alt={name}
        referrerPolicy="no-referrer"
        onError={() => setImgError(true)}
        className={`${SIZE_MAP[size]} rounded-full object-cover shrink-0 bg-slate-200 dark:bg-slate-800`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${SIZE_MAP[size]} ${getColorClass(name)} rounded-full flex items-center justify-center text-white font-semibold shrink-0 select-none`}
    >
      {getInitials(name)}
    </div>
  );
}
