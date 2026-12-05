import React from 'react';
import { NavLink } from 'react-router';
import { paths } from '../lib/paths';

/** Switches between admin sections. Hidden for non-admins (the pages show their own notice). */
export const AdminNav: React.FC<{ show: boolean }> = ({ show }) =>
  show ? (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 -mb-6 flex items-center gap-2">
      <span className="t-label mr-2">Admin</span>
      {[
        [paths.adminProjects, 'Projects'],
        [paths.adminDisputes, 'Disputes'],
      ].map(([to, label]) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            `px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
              isActive ? 'text-white bg-white/6' : 'text-slate-400 hover:text-slate-200 hover:bg-white/4'
            }`
          }
        >
          {label}
        </NavLink>
      ))}
    </div>
  ) : null;
