import type { LucideIcon } from 'lucide-react';
import {
  Bell,
  Building2,
  Globe,
  KeyRound,
  LayoutDashboard,
  Mail,
  MapPin,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
  Users,
  Briefcase,
  CreditCard,
} from 'lucide-react';
import type { PermissionCode } from '@/lib/permissions';

export interface NavItemConfig {
  id: string;
  label: string;
  path: string;
  icon: LucideIcon;
  requiredPermissions?: PermissionCode[];
  matchPaths?: string[];
}

export interface NavGroupConfig {
  id: string;
  title: string;
  items: NavItemConfig[];
}

/**
 * Modular Business Workspace navigation.
 * Future Phase 2 ERP modules (Sales, Inventory, Purchase, Finance, Logistics, Automation)
 * plug directly into this array with their corresponding permission gates.
 */
export const WORKSPACE_NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'overview',
    title: 'OVERVIEW',
    items: [
      {
        id: 'dashboard',
        label: 'Dashboard',
        path: '/app/dashboard',
        icon: LayoutDashboard,
        requiredPermissions: ['business.view'],
      },
    ],
  },
  {
    id: 'business-management',
    title: 'BUSINESS MANAGEMENT',
    items: [
      {
        id: 'business-profile',
        label: 'Business Profile',
        path: '/app/business/profile',
        icon: Building2,
        requiredPermissions: ['business.view'],
      },
      {
        id: 'branches',
        label: 'Branches',
        path: '/app/business/branches',
        icon: MapPin,
        requiredPermissions: ['branches.view'],
      },
    ],
  },
  {
    id: 'team-management',
    title: 'TEAM MANAGEMENT',
    items: [
      {
        id: 'employees',
        label: 'Employees',
        path: '/app/team/employees',
        icon: Users,
        requiredPermissions: ['employees.view'],
      },
      {
        id: 'invitations',
        label: 'Invitations',
        path: '/app/team/invitations',
        icon: Mail,
        requiredPermissions: ['invitations.view'],
      },
      {
        id: 'roles-permissions',
        label: 'Roles & Permissions',
        path: '/app/team/roles',
        icon: ShieldCheck,
        requiredPermissions: ['roles.view'],
        matchPaths: ['/app/team/roles', '/app/team/permissions'],
      },
    ],
  },
  {
    id: 'settings',
    title: 'SETTINGS',
    items: [
      {
        id: 'general-settings',
        label: 'General Settings',
        path: '/app/settings/general',
        icon: Settings,
        requiredPermissions: ['settings.view'],
      },
      {
        id: 'business-info',
        label: 'Business Information',
        path: '/app/settings/business-info',
        icon: SlidersHorizontal,
        requiredPermissions: ['settings.view'],
      },
      {
        id: 'regional-settings',
        label: 'Regional Settings',
        path: '/app/settings/regional',
        icon: Globe,
        requiredPermissions: ['settings.view'],
      },
      {
        id: 'notification-settings',
        label: 'Notifications',
        path: '/app/settings/notifications',
        icon: Bell,
        requiredPermissions: ['settings.view'],
      },
      {
        id: 'account-settings',
        label: 'Account Settings',
        path: '/app/settings/account',
        icon: UserCog,
      },
    ],
  },
];

export const SUPER_ADMIN_NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'platform-overview',
    title: 'PLATFORM OVERVIEW',
    items: [
      {
        id: 'admin-dashboard',
        label: 'Platform Dashboard',
        path: '/admin/dashboard',
        icon: LayoutDashboard,
      },
    ],
  },
  {
    id: 'tenant-directory',
    title: 'TENANTS & USERS',
    items: [
      {
        id: 'admin-businesses',
        label: 'Businesses',
        path: '/admin/businesses',
        icon: Briefcase,
        matchPaths: ['/admin/businesses'],
      },
      {
        id: 'admin-users',
        label: 'Platform Users',
        path: '/admin/users',
        icon: Users,
      },
    ],
  },
  {
    id: 'platform-config',
    title: 'BILLING & SYSTEM',
    items: [
      {
        id: 'admin-subscriptions',
        label: 'Subscriptions',
        path: '/admin/subscriptions',
        icon: CreditCard,
      },
      {
        id: 'admin-settings',
        label: 'Platform Settings',
        path: '/admin/settings',
        icon: KeyRound,
      },
    ],
  },
];

export const ROUTE_BREADCRUMBS: Record<string, { label: string; group?: string }> = {
  '/app/dashboard': { label: 'Dashboard', group: 'Overview' },
  '/app/business/profile': { label: 'Business Profile', group: 'Business Management' },
  '/app/business/branches': { label: 'Branches', group: 'Business Management' },
  '/app/team/employees': { label: 'Employees', group: 'Team Management' },
  '/app/team/invitations': { label: 'Invitations', group: 'Team Management' },
  '/app/team/roles': { label: 'Roles & Permissions', group: 'Team Management' },
  '/app/team/permissions': { label: 'Permission Matrix', group: 'Team Management' },
  '/app/settings/general': { label: 'General Settings', group: 'Settings' },
  '/app/settings/business-info': { label: 'Business Information', group: 'Settings' },
  '/app/settings/regional': { label: 'Regional Settings', group: 'Settings' },
  '/app/settings/notifications': { label: 'Notifications', group: 'Settings' },
  '/app/settings/account': { label: 'Account Settings', group: 'Settings' },
  '/admin/dashboard': { label: 'Platform Dashboard', group: 'Platform Admin' },
  '/admin/businesses': { label: 'Businesses', group: 'Platform Admin' },
  '/admin/users': { label: 'Platform Users', group: 'Platform Admin' },
  '/admin/subscriptions': { label: 'Subscriptions', group: 'Platform Admin' },
  '/admin/settings': { label: 'Platform Settings', group: 'Platform Admin' },
};
