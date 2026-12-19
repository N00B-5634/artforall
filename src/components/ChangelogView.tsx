/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { ChangelogEntry } from "../types";

interface ChangelogViewProps {
  entries: ChangelogEntry[];
}

export default function ChangelogView({ entries }: ChangelogViewProps) {
  return (
    <div className="max-w-2xl mx-auto space-y-6 animate-fade-in">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          Updates
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          What's new on ArtForAll.
        </p>
      </div>

      <div className="space-y-4">
        {entries.map((entry, idx) => (
          <article
            key={`${entry.version}-${idx}`}
            className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-3"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                {entry.version}
              </span>
              <span aria-hidden="true">·</span>
              <span>{entry.date}</span>
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              {entry.title}
            </h2>
            <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-300 list-disc pl-5 leading-relaxed">
              {entry.changes.map((c, i) => (
                <li key={i}>{c}</li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </div>
  );
}
