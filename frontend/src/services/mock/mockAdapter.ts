import { AxiosError, type AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import {
  ALL_PERMISSION_CODES,
  OWNER_PROTECTED_PERMISSIONS,
  PERMISSION_CATEGORIES,
  PERMISSION_MATRIX_ROWS,
  hasPermission,
  type PermissionCode,
} from '@/lib/permissions';
import type {
  ChangePasswordPayload,
  ForgotPasswordPayload,
  LoginPayload,
  RegisterPayload,
  ResetPasswordPayload,
  UpdateProfilePayload,
  User,
  VerifyEmailPayload,
} from '@/types/auth';
import type { EmployeeListParams, UpdateEmployeePayload } from '@/types/employee';
import type { CreateInvitationPayload, Invitation } from '@/types/invitation';
import type {
  CreateRolePayload,
  Role,
  UpdateRolePayload,
  UpdateRolePermissionsPayload,
} from '@/types/rbac';
import type {
  UpdateAddressSettingsPayload,
  UpdateGeneralSettingsPayload,
  UpdateNotificationSettingsPayload,
  UpdateRegionalSettingsPayload,
  UpdateTaxSettingsPayload,
} from '@/types/settings';
import type { PlatformSettings } from '@/types/superAdmin';
import type { Branch, BranchPayload, CreateBusinessPayload, Tenant } from '@/types/tenant';
import { slugify } from '@/utils/format';
import {
  buildDefaultRolesForTenant,
  getMockDb,
  getUserMemberships,
  recomputeDerivedCounts,
  setMockActiveUserId,
} from './mockDb';
import { handlePhase2MockRoute } from './phase2Handlers';
import { handlePhase3MockRoute } from './phase3Handlers';
import { buildDefaultUnitsForTenant } from './phase2Seed';
import { initializeAccountingForTenant } from './phase4Seed';
import { initializePhase5ForTenant } from './phase5Seed';
import { initializePhase6ForTenant } from './phase6Seed';
import { handleFinanceMockRoute } from './handlers/financeMockHandlers';
import { handlePhase5MockRoute } from './handlers/phase5MockHandlers';
import { handlePhase6MockRoute } from './handlers/phase6MockHandlers';

function delay(ms = 180): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function makeAxiosError(
  config: InternalAxiosRequestConfig,
  status: number,
  code: string,
  message: string,
  fieldErrors?: Record<string, string>,
): AxiosError {
  return new AxiosError(
    message,
    code,
    config,
    null,
    {
      data: { code, message, fieldErrors },
      status,
      statusText: message,
      headers: {} as AxiosHeaders,
      config,
    },
  );
}

function parseBody<T>(data: unknown): T {
  if (typeof data === 'string') {
    return JSON.parse(data) as T;
  }
  return structuredClone((data ?? {}) as T);
}

function requireAuthUser(config: InternalAxiosRequestConfig): User {
  const db = getMockDb();
  if (!db.activeUserId) {
    throw makeAxiosError(config, 401, 'UNAUTHENTICATED', 'Authentication session is missing or expired.');
  }
  const user = db.users.find((u) => u.id === db.activeUserId);
  if (!user) {
    setMockActiveUserId(null);
    throw makeAxiosError(config, 401, 'UNAUTHENTICATED', 'User session is no longer valid.');
  }
  if (user.status === 'suspended') {
    throw makeAxiosError(config, 403, 'ACCOUNT_SUSPENDED', 'Your platform account has been suspended.');
  }
  return user;
}

function requireTenantMembership(
  config: InternalAxiosRequestConfig,
  user: User,
  tenantId: string,
  requiredPermission?: PermissionCode,
) {
  const db = getMockDb();
  const memberships = getUserMemberships(db, user.id);
  const membership = memberships.find((m) => m.tenantId === tenantId);
  if (!membership) {
    throw makeAxiosError(
      config,
      403,
      'TENANT_ACCESS_DENIED',
      'You do not have active membership in this business.',
    );
  }
  if (membership.tenantStatus === 'suspended') {
    throw makeAxiosError(
      config,
      403,
      'TENANT_SUSPENDED',
      'This business workspace is currently suspended by the platform owner.',
    );
  }
  if (requiredPermission && !hasPermission(membership.permissions, requiredPermission)) {
    throw makeAxiosError(
      config,
      403,
      'PERMISSION_DENIED',
      `Missing required permission: ${requiredPermission}`,
    );
  }
  return membership;
}

function requirePlatformAdmin(config: InternalAxiosRequestConfig, user: User) {
  if (!user.isPlatformAdmin) {
    throw makeAxiosError(
      config,
      403,
      'PLATFORM_ADMIN_REQUIRED',
      'Access restricted to SaaS platform administrators.',
    );
  }
}

export async function mockApiAdapter(config: InternalAxiosRequestConfig): Promise<unknown> {
  const result = await routeMockRequest(config);
  return structuredClone(result);
}

async function routeMockRequest(config: InternalAxiosRequestConfig): Promise<unknown> {
  await delay(160);

  const db = getMockDb();
  const method = (config.method ?? 'get').toUpperCase();
  const rawUrl = config.url ?? '/';
  const [pathname = '/', queryString = ''] = rawUrl.split('?');
  const path = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const query = new URLSearchParams(queryString);
  const params = (config.params as Record<string, unknown> | undefined) ?? {};

  // ---- AUTH ROUTES ----
  if (path === '/auth/login/' && method === 'POST') {
    const body = parseBody<LoginPayload>(config.data);
    const emailLower = body.email.trim().toLowerCase();
    const cred = db.credentials.find((c) => c.email.toLowerCase() === emailLower);

    if (!cred || cred.password !== body.password) {
      throw makeAxiosError(config, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    const user = db.users.find((u) => u.id === cred.userId);
    if (!user) {
      throw makeAxiosError(config, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
    }

    if (!user.emailVerified) {
      db.pendingVerificationEmail = user.email;
      throw makeAxiosError(
        config,
        403,
        'EMAIL_NOT_VERIFIED',
        'Please verify your email address before signing in.',
      );
    }

    if (user.status === 'suspended') {
      throw makeAxiosError(config, 403, 'ACCOUNT_SUSPENDED', 'This account has been suspended.');
    }

    user.lastLoginAt = new Date().toISOString();
    setMockActiveUserId(user.id);

    return {
      user: { ...user },
      accessToken: `mock-mem-jwt-${user.id}`,
    };
  }

  if (path === '/auth/register/' && method === 'POST') {
    const body = parseBody<RegisterPayload>(config.data);
    const emailLower = body.email.trim().toLowerCase();

    if (db.users.some((u) => u.email.toLowerCase() === emailLower)) {
      throw makeAxiosError(
        config,
        409,
        'EMAIL_EXISTS',
        'An account with this email already exists.',
        { email: 'Email is already registered' },
      );
    }

    const newUser: User = {
      id: `user-${Date.now()}`,
      fullName: body.fullName.trim(),
      email: emailLower,
      phone: body.phone.trim(),
      emailVerified: false,
      isPlatformAdmin: false,
      status: 'active',
      createdAt: new Date().toISOString(),
    };

    db.users.push(newUser);
    db.credentials.push({
      userId: newUser.id,
      email: emailLower,
      password: body.password,
    });
    db.verificationCodes[emailLower] = '123456';
    db.pendingVerificationEmail = emailLower;

    return {
      user: { ...newUser },
      verificationRequired: true,
      message: 'Account created. Enter verification code 123456 to verify your email.',
    };
  }

  if (path === '/auth/verify-email/' && method === 'POST') {
    const body = parseBody<VerifyEmailPayload>(config.data);
    const emailLower = body.email.trim().toLowerCase();
    const expectedCode = db.verificationCodes[emailLower] ?? '123456';

    if (body.code.trim() !== expectedCode) {
      throw makeAxiosError(
        config,
        400,
        'INVALID_VERIFICATION_CODE',
        'Verification code is invalid. Use 123456 for mock verification.',
      );
    }

    const user = db.users.find((u) => u.email.toLowerCase() === emailLower);
    if (!user) {
      throw makeAxiosError(config, 404, 'USER_NOT_FOUND', 'No account found for this email.');
    }

    user.emailVerified = true;
    delete db.verificationCodes[emailLower];
    db.pendingVerificationEmail = null;
    setMockActiveUserId(user.id);

    return {
      user: { ...user },
      accessToken: `mock-mem-jwt-${user.id}`,
    };
  }

  if (path === '/auth/resend-verification/' && method === 'POST') {
    const body = parseBody<{ email: string }>(config.data);
    const emailLower = body.email.trim().toLowerCase();
    const user = db.users.find((u) => u.email.toLowerCase() === emailLower);
    if (!user) {
      throw makeAxiosError(config, 404, 'USER_NOT_FOUND', 'No account found for that email.');
    }
    db.verificationCodes[emailLower] = '123456';
    return { message: 'Verification code (123456) dispatched.' };
  }

  if (path === '/auth/forgot-password/' && method === 'POST') {
    const body = parseBody<ForgotPasswordPayload>(config.data);
    const emailLower = body.email.trim().toLowerCase();
    const user = db.users.find((u) => u.email.toLowerCase() === emailLower);
    if (user) {
      db.resetTokens['demo-reset-token'] = emailLower;
    }
    return {
      message:
        'If an account exists for that email, a password reset link has been generated.',
      demoResetToken: 'demo-reset-token',
    };
  }

  if (path === '/auth/reset-password/' && method === 'POST') {
    const body = parseBody<ResetPasswordPayload>(config.data);
    const email = db.resetTokens[body.token];
    if (!email) {
      throw makeAxiosError(
        config,
        400,
        'INVALID_RESET_TOKEN',
        'This password reset link is invalid or has expired.',
      );
    }
    const cred = db.credentials.find((c) => c.email.toLowerCase() === email.toLowerCase());
    if (cred) {
      cred.password = body.password;
    }
    delete db.resetTokens[body.token];
    return { message: 'Password updated successfully. You can now sign in.' };
  }

  if (path === '/auth/logout/' && method === 'POST') {
    setMockActiveUserId(null);
    return { success: true };
  }

  if (path === '/auth/token/refresh/' && method === 'POST') {
    const user = requireAuthUser(config);
    return { accessToken: `mock-mem-jwt-${user.id}-${Date.now()}` };
  }

  if (path === '/auth/me/' && method === 'GET') {
    const user = requireAuthUser(config);
    const memberships = getUserMemberships(db, user.id);
    return { user: { ...user }, memberships };
  }

  if (path === '/auth/profile/' && method === 'PATCH') {
    const user = requireAuthUser(config);
    const body = parseBody<UpdateProfilePayload>(config.data);
    user.fullName = body.fullName.trim();
    user.phone = body.phone.trim();
    if (body.avatarUrl !== undefined) {
      user.avatarUrl = body.avatarUrl;
    }
    for (const emp of db.employees) {
      if (emp.userId === user.id) {
        emp.fullName = user.fullName;
        emp.phone = user.phone;
        emp.avatarUrl = user.avatarUrl;
      }
    }
    return { ...user };
  }

  if (path === '/auth/change-password/' && method === 'POST') {
    const user = requireAuthUser(config);
    const body = parseBody<ChangePasswordPayload>(config.data);
    const cred = db.credentials.find((c) => c.userId === user.id);
    if (!cred || cred.password !== body.currentPassword) {
      throw makeAxiosError(
        config,
        400,
        'INCORRECT_PASSWORD',
        'Current password is incorrect.',
        { currentPassword: 'Current password is incorrect' },
      );
    }
    cred.password = body.newPassword;
    return { message: 'Password changed successfully.' };
  }

  // ---- TENANTS LIST / CREATE ----
  if (path === '/tenants/' && method === 'GET') {
    const user = requireAuthUser(config);
    return getUserMemberships(db, user.id);
  }

  if (path === '/tenants/' && method === 'POST') {
    const user = requireAuthUser(config);
    const body = parseBody<CreateBusinessPayload>(config.data);
    const nowIso = new Date().toISOString();
    const tenantId = `tenant-${Date.now()}`;

    const newTenant: Tenant = {
      id: tenantId,
      name: body.name.trim(),
      slug: `${slugify(body.name)}-${Date.now().toString().slice(-4)}`,
      logoUrl: body.logoUrl || undefined,
      businessType: body.businessType,
      category: body.category,
      description: body.description.trim(),
      email: body.email.trim(),
      phone: body.phone.trim(),
      website: body.website?.trim() || undefined,
      contactPerson: body.contactPerson.trim(),
      status: 'active',
      address: {
        addressLine1: body.addressLine1.trim(),
        addressLine2: body.addressLine2?.trim() || undefined,
        city: body.city.trim(),
        state: body.state.trim(),
        country: body.country.trim(),
        postalCode: body.postalCode.trim(),
      },
      registration: {
        gstin: body.gstin?.trim() || undefined,
        pan: body.pan?.trim() || undefined,
        registrationNumber: body.registrationNumber?.trim() || undefined,
        taxRegistrationType: body.gstin?.trim() ? 'Regular GST' : 'Unregistered',
      },
      preferences: {
        currency: body.currency,
        timezone: body.timezone,
        financialYearStart: body.financialYearStart,
        dateFormat: body.dateFormat,
        timeFormat: '12h',
      },
      ownerId: user.id,
      planName: 'Starter',
      employeeCount: 1,
      branchCount: 1,
      createdAt: nowIso,
    };

    const seededRoles = buildDefaultRolesForTenant(tenantId, nowIso);
    const ownerRole = seededRoles.find((r) => r.isOwnerRole)!;

    const headBranch: Branch = {
      id: `branch-${Date.now()}`,
      tenantId,
      name: `${body.city.trim()} Head Office`,
      code: `${body.city.trim().slice(0, 3).toUpperCase()}-HQ`,
      type: 'Head Office',
      email: body.email.trim(),
      phone: body.phone.trim(),
      managerName: user.fullName,
      addressLine1: body.addressLine1.trim(),
      city: body.city.trim(),
      state: body.state.trim(),
      country: body.country.trim(),
      postalCode: body.postalCode.trim(),
      isPrimary: true,
      status: 'active',
      createdAt: nowIso,
    };

    db.tenants.push(newTenant);
    db.roles.push(...seededRoles);
    db.units.push(...buildDefaultUnitsForTenant(tenantId, nowIso));
    initializeAccountingForTenant(db, newTenant, { lockHistorical: false, nowIso });
    initializePhase5ForTenant(db, newTenant, nowIso);
    initializePhase6ForTenant(db, newTenant, nowIso);
    db.branches.push(headBranch);
    db.employees.push({
      id: `emp-${Date.now()}`,
      tenantId,
      userId: user.id,
      fullName: user.fullName,
      email: user.email,
      phone: user.phone,
      avatarUrl: user.avatarUrl,
      roleId: ownerRole.id,
      roleName: ownerRole.name,
      department: 'Executive',
      branchName: headBranch.name,
      status: 'active',
      isOwner: true,
      dateJoined: nowIso,
    });

    db.settingsByTenant[tenantId] = {
      tenantId,
      general: {
        name: newTenant.name,
        logoUrl: newTenant.logoUrl,
        description: newTenant.description,
        category: newTenant.category,
        email: newTenant.email,
        phone: newTenant.phone,
        website: newTenant.website,
      },
      address: { ...newTenant.address },
      registration: { ...newTenant.registration },
      regional: { ...newTenant.preferences },
      notifications: {
        emailNotifications: true,
        inAppNotifications: true,
        orderNotifications: true,
        paymentNotifications: true,
        employeeNotifications: true,
        systemNotifications: true,
      },
    };

    recomputeDerivedCounts(db);

    return {
      tenant: { ...newTenant },
      membership: getUserMemberships(db, user.id).find((m) => m.tenantId === tenantId)!,
    };
  }

  // ---- INVITATION LOOKUP / ACCEPT / REJECT ----
  const lookupMatch = path.match(/^\/invitations\/lookup\/([^/]+)\/$/);
  if (lookupMatch && method === 'GET') {
    const user = requireAuthUser(config);
    const code = decodeURIComponent(lookupMatch[1]!).trim().toUpperCase();
    const invitation = db.invitations.find((inv) => inv.inviteCode.toUpperCase() === code);

    if (!invitation) {
      throw makeAxiosError(
        config,
        404,
        'INVITATION_NOT_FOUND',
        'No business invitation matches this code.',
      );
    }

    const isExpired = new Date(invitation.expiresAt).getTime() < Date.now();
    if (isExpired && invitation.status === 'pending') {
      invitation.status = 'expired';
    }

    const emailMatches = invitation.inviteeEmail.toLowerCase() === user.email.toLowerCase();
    let canAccept = invitation.status === 'pending' && emailMatches;
    let reason: string | undefined;

    if (invitation.status !== 'pending') {
      canAccept = false;
      reason = `Invitation is ${invitation.status}.`;
    } else if (!emailMatches) {
      canAccept = false;
      reason = `This private invitation was issued to ${invitation.inviteeEmail}. Sign in with that account to accept.`;
    }

    return {
      invitation: { ...invitation },
      canAccept,
      reason,
    };
  }

  const acceptMatch = path.match(/^\/invitations\/([^/]+)\/accept\/$/);
  if (acceptMatch && method === 'POST') {
    const user = requireAuthUser(config);
    const code = decodeURIComponent(acceptMatch[1]!).trim().toUpperCase();
    const invitation = db.invitations.find((inv) => inv.inviteCode.toUpperCase() === code);

    if (!invitation || invitation.status !== 'pending') {
      throw makeAxiosError(
        config,
        400,
        'INVITATION_UNAVAILABLE',
        'This invitation is no longer active.',
      );
    }

    if (invitation.inviteeEmail.toLowerCase() !== user.email.toLowerCase()) {
      throw makeAxiosError(
        config,
        403,
        'INVITATION_UNAUTHORIZED',
        'Private invitations can only be accepted by the invited email account.',
      );
    }

    const existingEmp = db.employees.find(
      (e) => e.tenantId === invitation.tenantId && e.userId === user.id,
    );
    if (!existingEmp) {
      const primaryBranch = db.branches.find(
        (b) => b.tenantId === invitation.tenantId && b.isPrimary,
      );
      db.employees.push({
        id: `emp-${Date.now()}`,
        tenantId: invitation.tenantId,
        userId: user.id,
        fullName: user.fullName,
        email: user.email,
        phone: user.phone,
        roleId: invitation.roleId,
        roleName: invitation.roleName,
        department: invitation.department,
        branchName: primaryBranch?.name,
        status: 'active',
        isOwner: false,
        dateJoined: new Date().toISOString(),
      });
    } else {
      existingEmp.status = 'active';
      existingEmp.roleId = invitation.roleId;
      existingEmp.roleName = invitation.roleName;
    }

    invitation.status = 'accepted';
    recomputeDerivedCounts(db);

    const membership = getUserMemberships(db, user.id).find(
      (m) => m.tenantId === invitation.tenantId,
    );
    return { invitation: { ...invitation }, membership };
  }

  const rejectMatch = path.match(/^\/invitations\/([^/]+)\/reject\/$/);
  if (rejectMatch && method === 'POST') {
    const user = requireAuthUser(config);
    const code = decodeURIComponent(rejectMatch[1]!).trim().toUpperCase();
    const invitation = db.invitations.find((inv) => inv.inviteCode.toUpperCase() === code);
    if (!invitation || invitation.status !== 'pending') {
      throw makeAxiosError(config, 400, 'INVITATION_UNAVAILABLE', 'Invitation cannot be rejected.');
    }
    if (invitation.inviteeEmail.toLowerCase() !== user.email.toLowerCase()) {
      throw makeAxiosError(
        config,
        403,
        'INVITATION_UNAUTHORIZED',
        'You are not authorized to respond to this invitation.',
      );
    }
    invitation.status = 'revoked';
    return { invitation: { ...invitation } };
  }

  // ---- TENANT-SCOPED ROUTES (/tenants/:tenantId/...) ----
  const tenantDetailMatch = path.match(/^\/tenants\/([^/]+)\/$/);
  if (tenantDetailMatch) {
    const tenantId = tenantDetailMatch[1]!;
    const user = requireAuthUser(config);

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'business.view');
      const tenant = db.tenants.find((t) => t.id === tenantId);
      if (!tenant) throw makeAxiosError(config, 404, 'TENANT_NOT_FOUND', 'Business not found.');
      return { ...tenant };
    }
  }

  // Notifications
  const notifListMatch = path.match(/^\/tenants\/([^/]+)\/notifications\/$/);
  if (notifListMatch && method === 'GET') {
    const tenantId = notifListMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId);
    return db.notifications.filter((n) => n.tenantId === tenantId || n.tenantId === null);
  }

  const notifReadMatch = path.match(/^\/tenants\/([^/]+)\/notifications\/([^/]+)\/read\/$/);
  if (notifReadMatch && method === 'POST') {
    const [, tenantId, notifId] = notifReadMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!);
    const notif = db.notifications.find((n) => n.id === notifId && n.tenantId === tenantId);
    if (notif) notif.read = true;
    return { success: true };
  }

  // Branches
  const branchesListMatch = path.match(/^\/tenants\/([^/]+)\/branches\/$/);
  if (branchesListMatch) {
    const tenantId = branchesListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'branches.view');
      return db.branches.filter((b) => b.tenantId === tenantId);
    }
    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'branches.create');
      const body = parseBody<BranchPayload>(config.data);
      if (body.isPrimary) {
        db.branches
          .filter((b) => b.tenantId === tenantId)
          .forEach((b) => {
            b.isPrimary = false;
          });
      }
      const created: Branch = {
        id: `branch-${Date.now()}`,
        tenantId,
        ...body,
        createdAt: new Date().toISOString(),
      };
      db.branches.push(created);
      recomputeDerivedCounts(db);
      return { ...created };
    }
  }

  const branchDetailMatch = path.match(/^\/tenants\/([^/]+)\/branches\/([^/]+)\/$/);
  if (branchDetailMatch) {
    const [, tenantId, branchId] = branchDetailMatch;
    const user = requireAuthUser(config);
    const branch = db.branches.find((b) => b.id === branchId && b.tenantId === tenantId);
    if (!branch) throw makeAxiosError(config, 404, 'BRANCH_NOT_FOUND', 'Branch not found.');

    if (method === 'PATCH') {
      requireTenantMembership(config, user, tenantId!, 'branches.update');
      const body = parseBody<Partial<BranchPayload>>(config.data);
      if (body.isPrimary) {
        db.branches
          .filter((b) => b.tenantId === tenantId)
          .forEach((b) => {
            b.isPrimary = false;
          });
      }
      Object.assign(branch, body);
      return { ...branch };
    }

    if (method === 'DELETE') {
      requireTenantMembership(config, user, tenantId!, 'branches.delete');
      if (branch.isPrimary) {
        throw makeAxiosError(
          config,
          400,
          'CANNOT_DELETE_PRIMARY_BRANCH',
          'Set another branch as primary before removing this branch.',
        );
      }
      db.branches = db.branches.filter((b) => b.id !== branchId);
      recomputeDerivedCounts(db);
      return { success: true };
    }
  }

  // Employees
  const empListMatch = path.match(/^\/tenants\/([^/]+)\/employees\/$/);
  if (empListMatch && method === 'GET') {
    const tenantId = empListMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'employees.view');

    const filter: EmployeeListParams = {
      search: (params.search as string | undefined) ?? query.get('search') ?? '',
      roleId: (params.roleId as string | undefined) ?? query.get('roleId') ?? 'all',
      department: (params.department as string | undefined) ?? query.get('department') ?? 'all',
      status:
        ((params.status as EmployeeListParams['status']) ??
          (query.get('status') as EmployeeListParams['status'])) ||
        'all',
      page: Number(params.page ?? query.get('page') ?? 1),
      pageSize: Number(params.pageSize ?? query.get('pageSize') ?? 5),
    };

    let list = db.employees.filter((e) => e.tenantId === tenantId);

    if (filter.search) {
      const q = filter.search.trim().toLowerCase();
      list = list.filter(
        (e) =>
          e.fullName.toLowerCase().includes(q) ||
          e.email.toLowerCase().includes(q) ||
          e.phone.toLowerCase().includes(q) ||
          e.department.toLowerCase().includes(q),
      );
    }

    if (filter.roleId && filter.roleId !== 'all') {
      list = list.filter((e) => e.roleId === filter.roleId);
    }
    if (filter.department && filter.department !== 'all') {
      list = list.filter((e) => e.department === filter.department);
    }
    if (filter.status && filter.status !== 'all') {
      list = list.filter((e) => e.status === filter.status);
    }

    const total = list.length;
    const pageSize = Math.max(1, filter.pageSize ?? 5);
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.min(Math.max(1, filter.page ?? 1), totalPages);
    const startIdx = (page - 1) * pageSize;

    return {
      items: list.slice(startIdx, startIdx + pageSize),
      total,
      page,
      pageSize,
      totalPages,
    };
  }

  const empDetailMatch = path.match(/^\/tenants\/([^/]+)\/employees\/([^/]+)\/$/);
  if (empDetailMatch) {
    const [, tenantId, empId] = empDetailMatch;
    const user = requireAuthUser(config);
    const emp = db.employees.find((e) => e.id === empId && e.tenantId === tenantId);
    if (!emp) throw makeAxiosError(config, 404, 'EMPLOYEE_NOT_FOUND', 'Employee not found.');

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId!, 'employees.view');
      return { ...emp };
    }
    if (method === 'PATCH') {
      requireTenantMembership(config, user, tenantId!, 'employees.update');
      const body = parseBody<UpdateEmployeePayload>(config.data);
      const targetRole = db.roles.find(
        (r) => r.id === body.roleId && r.tenantId === tenantId,
      );
      if (!targetRole) {
        throw makeAxiosError(config, 400, 'INVALID_ROLE', 'Selected role does not exist.');
      }
      if (emp.isOwner && !targetRole.isOwnerRole) {
        const activeOwners = db.employees.filter(
          (e) => e.tenantId === tenantId && e.isOwner && e.status === 'active',
        );
        if (activeOwners.length <= 1) {
          throw makeAxiosError(
            config,
            400,
            'SOLE_OWNER_PROTECTED',
            'Cannot demote the sole active Business Owner.',
          );
        }
      }
      emp.fullName = body.fullName.trim();
      emp.phone = body.phone.trim();
      emp.department = body.department.trim();
      emp.roleId = targetRole.id;
      emp.roleName = targetRole.name;
      emp.isOwner = targetRole.isOwnerRole;
      if (body.branchName !== undefined) emp.branchName = body.branchName;
      recomputeDerivedCounts(db);
      return { ...emp };
    }
  }

  const empStatusMatch = path.match(/^\/tenants\/([^/]+)\/employees\/([^/]+)\/status\/$/);
  if (empStatusMatch && method === 'PATCH') {
    const [, tenantId, empId] = empStatusMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'employees.deactivate');

    const emp = db.employees.find((e) => e.id === empId && e.tenantId === tenantId);
    if (!emp) throw makeAxiosError(config, 404, 'EMPLOYEE_NOT_FOUND', 'Employee not found.');

    const body = parseBody<{ status: 'active' | 'inactive' }>(config.data);
    if (emp.isOwner && body.status === 'inactive') {
      throw makeAxiosError(
        config,
        400,
        'CANNOT_DEACTIVATE_OWNER',
        'The Business Owner account cannot be deactivated.',
      );
    }

    emp.status = body.status;
    return { ...emp };
  }

  // Tenant Invitations
  const tenantInvListMatch = path.match(/^\/tenants\/([^/]+)\/invitations\/$/);
  if (tenantInvListMatch) {
    const tenantId = tenantInvListMatch[1]!;
    const user = requireAuthUser(config);

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'invitations.view');
      return db.invitations
        .filter((inv) => inv.tenantId === tenantId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'invitations.create');
      const body = parseBody<CreateInvitationPayload>(config.data);
      const emailLower = body.inviteeEmail.trim().toLowerCase();

      const alreadyMember = db.employees.some(
        (e) => e.tenantId === tenantId && e.email.toLowerCase() === emailLower && e.status === 'active',
      );
      if (alreadyMember) {
        throw makeAxiosError(
          config,
          409,
          'ALREADY_EMPLOYEE',
          'An active employee with this email already belongs to this business.',
        );
      }

      const duplicatePending = db.invitations.some(
        (inv) =>
          inv.tenantId === tenantId &&
          inv.inviteeEmail.toLowerCase() === emailLower &&
          inv.status === 'pending',
      );
      if (duplicatePending) {
        throw makeAxiosError(
          config,
          409,
          'INVITATION_EXISTS',
          'A pending invitation already exists for this email.',
        );
      }

      const tenant = db.tenants.find((t) => t.id === tenantId)!;
      const role = db.roles.find((r) => r.id === body.roleId && r.tenantId === tenantId);
      if (!role) {
        throw makeAxiosError(config, 400, 'INVALID_ROLE', 'Assigned role not found.');
      }

      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      const shortPrefix = tenant.name.replace(/[^A-Za-z]/g, '').slice(0, 4).toUpperCase() || 'BIZ';
      const inviteCode = `INV-${shortPrefix}-${Math.floor(1000 + Math.random() * 9000)}`;

      const nowIso = new Date().toISOString();
      const created: Invitation = {
        id: `inv-${Date.now()}`,
        tenantId,
        tenantName: tenant.name,
        tenantCategory: tenant.category,
        inviteeName: body.inviteeName.trim(),
        inviteeEmail: emailLower,
        inviteePhone: body.inviteePhone.trim(),
        department: body.department.trim(),
        roleId: role.id,
        roleName: role.name,
        invitedByName: user.fullName,
        invitedByEmail: user.email,
        message: body.message?.trim() || undefined,
        inviteCode,
        status: 'pending',
        deliveryStatus: 'simulated',
        deliveryMessage: 'Simulated in mock mode (no email sent).',
        lastSentAt: nowIso,
        deliveryAttempts: 1,
        joinLink: `/businesses/join?code=${encodeURIComponent(inviteCode)}`,
        expiresAt,
        createdAt: nowIso,
      };

      db.invitations.unshift(created);
      return { ...created };
    }
  }

  const revokeInvMatch = path.match(/^\/tenants\/([^/]+)\/invitations\/([^/]+)\/revoke\/$/);
  if (revokeInvMatch && method === 'POST') {
    const [, tenantId, invId] = revokeInvMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'invitations.revoke');
    const inv = db.invitations.find((i) => i.id === invId && i.tenantId === tenantId);
    if (!inv) throw makeAxiosError(config, 404, 'INVITATION_NOT_FOUND', 'Invitation not found.');
    if (inv.status !== 'pending') {
      throw makeAxiosError(config, 400, 'CANNOT_REVOKE', 'Only pending invitations can be revoked.');
    }
    inv.status = 'revoked';
    return { ...inv };
  }

  const resendInvMatch = path.match(/^\/tenants\/([^/]+)\/invitations\/([^/]+)\/resend\/$/);
  if (resendInvMatch && method === 'POST') {
    const [, tenantId, invId] = resendInvMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'invitations.create');
    const inv = db.invitations.find((i) => i.id === invId && i.tenantId === tenantId);
    if (!inv) throw makeAxiosError(config, 404, 'INVITATION_NOT_FOUND', 'Invitation not found.');
    inv.expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
    inv.status = 'pending';
    inv.deliveryStatus = 'simulated';
    inv.deliveryMessage = 'Simulated in mock mode (no email sent).';
    inv.lastSentAt = new Date().toISOString();
    inv.deliveryAttempts = (inv.deliveryAttempts ?? 0) + 1;
    inv.joinLink = `/businesses/join?code=${encodeURIComponent(inv.inviteCode)}`;
    return { ...inv };
  }

  // Roles & Permissions
  const rolesListMatch = path.match(/^\/tenants\/([^/]+)\/roles\/$/);
  if (rolesListMatch) {
    const tenantId = rolesListMatch[1]!;
    const user = requireAuthUser(config);

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'roles.view');
      recomputeDerivedCounts(db);
      return db.roles.filter((r) => r.tenantId === tenantId);
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'roles.create');
      const body = parseBody<CreateRolePayload>(config.data);
      const duplicate = db.roles.some(
        (r) => r.tenantId === tenantId && r.name.toLowerCase() === body.name.trim().toLowerCase(),
      );
      if (duplicate) {
        throw makeAxiosError(
          config,
          409,
          'ROLE_EXISTS',
          'A role with this name already exists in this business.',
        );
      }

      const nowIso = new Date().toISOString();
      const created: Role = {
        id: `role-${tenantId}-${Date.now()}`,
        tenantId,
        name: body.name.trim(),
        description: body.description.trim(),
        isSystem: false,
        isOwnerRole: false,
        permissions: body.permissions ? [...body.permissions] : ['business.view'],
        employeeCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.roles.push(created);
      return { ...created };
    }
  }

  const roleDuplicateMatch = path.match(/^\/tenants\/([^/]+)\/roles\/([^/]+)\/duplicate\/$/);
  if (roleDuplicateMatch && method === 'POST') {
    const [, tenantId, roleId] = roleDuplicateMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'roles.create');

    const source = db.roles.find((r) => r.id === roleId && r.tenantId === tenantId);
    if (!source) throw makeAxiosError(config, 404, 'ROLE_NOT_FOUND', 'Role not found.');

    const nowIso = new Date().toISOString();
    let copyName = `${source.name} (Copy)`;
    let suffix = 2;
    while (
      db.roles.some(
        (r) => r.tenantId === tenantId && r.name.toLowerCase() === copyName.toLowerCase(),
      )
    ) {
      copyName = `${source.name} (Copy ${suffix})`;
      suffix += 1;
    }

    const cloned: Role = {
      id: `role-${tenantId}-${Date.now()}`,
      tenantId: tenantId!,
      name: copyName,
      description: source.description,
      isSystem: false,
      isOwnerRole: false,
      permissions: [...source.permissions],
      employeeCount: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    db.roles.push(cloned);
    return { ...cloned };
  }

  const roleDetailMatch = path.match(/^\/tenants\/([^/]+)\/roles\/([^/]+)\/$/);
  if (roleDetailMatch) {
    const [, tenantId, roleId] = roleDetailMatch;
    const user = requireAuthUser(config);
    const role = db.roles.find((r) => r.id === roleId && r.tenantId === tenantId);
    if (!role) throw makeAxiosError(config, 404, 'ROLE_NOT_FOUND', 'Role not found.');

    if (method === 'PATCH') {
      requireTenantMembership(config, user, tenantId!, 'roles.update');
      const body = parseBody<UpdateRolePayload>(config.data);
      if (role.isOwnerRole && body.name.trim() !== role.name) {
        throw makeAxiosError(
          config,
          400,
          'OWNER_ROLE_PROTECTED',
          'The Business Owner system role name cannot be renamed.',
        );
      }
      role.name = body.name.trim();
      role.description = body.description.trim();
      role.updatedAt = new Date().toISOString();

      for (const emp of db.employees) {
        if (emp.roleId === role.id) emp.roleName = role.name;
      }
      return { ...role };
    }

    if (method === 'DELETE') {
      requireTenantMembership(config, user, tenantId!, 'roles.delete');
      if (role.isSystem) {
        throw makeAxiosError(
          config,
          400,
          'SYSTEM_ROLE_PROTECTED',
          'System-protected roles cannot be deleted.',
        );
      }
      recomputeDerivedCounts(db);
      if (role.employeeCount > 0) {
        throw makeAxiosError(
          config,
          400,
          'ROLE_IN_USE',
          `Reassign ${role.employeeCount} employee(s) before deleting this role.`,
        );
      }
      db.roles = db.roles.filter((r) => r.id !== roleId);
      return { success: true };
    }
  }

  const permissionsMetaMatch = path.match(/^\/tenants\/([^/]+)\/permissions\/$/);
  if (permissionsMetaMatch && method === 'GET') {
    const tenantId = permissionsMetaMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'roles.view');
    return {
      categories: PERMISSION_CATEGORIES,
      rows: PERMISSION_MATRIX_ROWS,
      allCodes: ALL_PERMISSION_CODES,
      ownerProtectedCodes: OWNER_PROTECTED_PERMISSIONS,
    };
  }

  const rolePermsMatch = path.match(/^\/tenants\/([^/]+)\/roles\/([^/]+)\/permissions\/$/);
  if (rolePermsMatch && method === 'PATCH') {
    const [, tenantId, roleId] = rolePermsMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'roles.assign_permissions');

    const role = db.roles.find((r) => r.id === roleId && r.tenantId === tenantId);
    if (!role) throw makeAxiosError(config, 404, 'ROLE_NOT_FOUND', 'Role not found.');

    const body = parseBody<UpdateRolePermissionsPayload>(config.data);
    let nextPermissions = [...new Set(body.permissions)];

    if (role.isOwnerRole) {
      const missingProtected = OWNER_PROTECTED_PERMISSIONS.filter(
        (code) => !nextPermissions.includes(code),
      );
      if (missingProtected.length > 0) {
        throw makeAxiosError(
          config,
          400,
          'OWNER_PRIVILEGES_REQUIRED',
          'Required Business Owner administrative permissions cannot be removed.',
        );
      }
      nextPermissions = [...new Set([...nextPermissions, ...OWNER_PROTECTED_PERMISSIONS])];
    }

    role.permissions = nextPermissions;
    role.updatedAt = new Date().toISOString();
    return { ...role };
  }

  // Business Settings
  const settingsGetMatch = path.match(/^\/tenants\/([^/]+)\/settings\/$/);
  if (settingsGetMatch && method === 'GET') {
    const tenantId = settingsGetMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'settings.view');
    const settings = db.settingsByTenant[tenantId];
    if (!settings) throw makeAxiosError(config, 404, 'SETTINGS_NOT_FOUND', 'Settings not found.');
    return structuredClone(settings);
  }

  const settingsSectionMatch = path.match(
    /^\/tenants\/([^/]+)\/settings\/(general|address|tax|regional|notifications)\/$/,
  );
  if (settingsSectionMatch && method === 'PATCH') {
    const [, tenantId, section] = settingsSectionMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'settings.update');

    const settings = db.settingsByTenant[tenantId!];
    const tenant = db.tenants.find((t) => t.id === tenantId);
    if (!settings || !tenant) {
      throw makeAxiosError(config, 404, 'SETTINGS_NOT_FOUND', 'Business settings not found.');
    }

    if (section === 'general') {
      const body = parseBody<UpdateGeneralSettingsPayload>(config.data);
      settings.general = { ...body };
      tenant.name = body.name;
      tenant.logoUrl = body.logoUrl;
      tenant.description = body.description;
      tenant.category = body.category;
      tenant.email = body.email;
      tenant.phone = body.phone;
      tenant.website = body.website;
    } else if (section === 'address') {
      const body = parseBody<UpdateAddressSettingsPayload>(config.data);
      settings.address = { ...body };
      tenant.address = { ...body };
    } else if (section === 'tax') {
      const body = parseBody<UpdateTaxSettingsPayload>(config.data);
      settings.registration = { ...body };
      tenant.registration = { ...body };
    } else if (section === 'regional') {
      const body = parseBody<UpdateRegionalSettingsPayload>(config.data);
      settings.regional = { ...body };
      tenant.preferences = { ...body };
    } else if (section === 'notifications') {
      const body = parseBody<UpdateNotificationSettingsPayload>(config.data);
      settings.notifications = { ...body };
    }

    return structuredClone(settings);
  }

  // ---- SUPER ADMIN PLATFORM ROUTES ----
  if (path === '/platform/metrics/' && method === 'GET') {
    const user = requireAuthUser(config);
    requirePlatformAdmin(config, user);
    recomputeDerivedCounts(db);
    return {
      totalBusinesses: db.tenants.length,
      activeBusinesses: db.tenants.filter((t) => t.status === 'active').length,
      suspendedBusinesses: db.tenants.filter((t) => t.status === 'suspended').length,
      totalUsers: db.users.length,
      verifiedUsers: db.users.filter((u) => u.emailVerified).length,
      pendingOnboarding: db.tenants.filter((t) => t.status === 'pending_setup').length,
      totalAutomationExecutions: db.automationExecutions.length,
      totalDomainEvents: db.domainEvents.length,
    };
  }

  if (path === '/platform/businesses/' && method === 'GET') {
    const user = requireAuthUser(config);
    requirePlatformAdmin(config, user);
    recomputeDerivedCounts(db);

    return db.tenants.map((t) => {
      const owner = db.users.find((u) => u.id === t.ownerId);
      return {
        id: t.id,
        name: t.name,
        category: t.category,
        ownerName: owner?.fullName ?? t.contactPerson,
        ownerEmail: owner?.email ?? t.email,
        planName: t.planName,
        status: t.status,
        employeeCount: t.employeeCount,
        branchCount: t.branchCount,
        country: t.address.country,
        createdAt: t.createdAt,
      };
    });
  }

  const platformBizDetailMatch = path.match(/^\/platform\/businesses\/([^/]+)\/$/);
  if (platformBizDetailMatch && method === 'GET') {
    const tenantId = platformBizDetailMatch[1]!;
    const user = requireAuthUser(config);
    requirePlatformAdmin(config, user);
    const tenant = db.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw makeAxiosError(config, 404, 'TENANT_NOT_FOUND', 'Business not found.');
    const owner = db.users.find((u) => u.id === tenant.ownerId);
    const branches = db.branches.filter((b) => b.tenantId === tenant.id);
    return {
      tenant: { ...tenant },
      owner: owner ? { ...owner } : null,
      branches,
    };
  }

  const platformBizStatusMatch = path.match(/^\/platform\/businesses\/([^/]+)\/status\/$/);
  if (platformBizStatusMatch && method === 'PATCH') {
    const tenantId = platformBizStatusMatch[1]!;
    const user = requireAuthUser(config);
    requirePlatformAdmin(config, user);
    const tenant = db.tenants.find((t) => t.id === tenantId);
    if (!tenant) throw makeAxiosError(config, 404, 'TENANT_NOT_FOUND', 'Business not found.');
    const body = parseBody<{ status: Tenant['status'] }>(config.data);
    tenant.status = body.status;
    db.platformAuditLogs.unshift({
      id: `pal-${Date.now()}`,
      eventType: 'tenant.status_changed',
      actorUserId: user.id,
      actorEmail: user.email,
      actorName: user.fullName,
      targetTenantId: tenant.id,
      targetTenantName: tenant.name,
      summary: `Tenant "${tenant.name}" status changed to "${tenant.status}".`,
      status: tenant.status === 'suspended' ? 'warning' : 'success',
      occurredAt: new Date().toISOString(),
    });
    return { ...tenant };
  }

  if (path === '/platform/users/' && method === 'GET') {
    const user = requireAuthUser(config);
    requirePlatformAdmin(config, user);
    return db.users.map((u) => ({
      id: u.id,
      fullName: u.fullName,
      email: u.email,
      phone: u.phone,
      isPlatformAdmin: u.isPlatformAdmin,
      emailVerified: u.emailVerified,
      status: u.status,
      businessCount: db.employees.filter((e) => e.userId === u.id && e.status === 'active').length,
      createdAt: u.createdAt,
      lastLoginAt: u.lastLoginAt,
    }));
  }

  if (path === '/platform/subscriptions/' && method === 'GET') {
    const user = requireAuthUser(config);
    requirePlatformAdmin(config, user);
    return db.subscriptionPlans.map((plan) => ({
      ...plan,
      activeTenantCount: db.tenants.filter((t) => t.planName === plan.name).length,
    }));
  }

  if (path === '/platform/settings/') {
    const user = requireAuthUser(config);
    requirePlatformAdmin(config, user);
    if (method === 'GET') {
      return { ...db.platformSettings };
    }
    if (method === 'PATCH') {
      const body = parseBody<PlatformSettings>(config.data);
      db.platformSettings = { ...body };
      db.platformAuditLogs.unshift({
        id: `pal-${Date.now()}`,
        eventType: 'platform.settings_updated',
        actorUserId: user.id,
        actorEmail: user.email,
        actorName: user.fullName,
        summary: `Updated global SaaS settings (Maintenance mode: ${body.maintenanceMode ? 'ON' : 'OFF'}).`,
        status: body.maintenanceMode ? 'warning' : 'success',
        occurredAt: new Date().toISOString(),
      });
      return { ...db.platformSettings };
    }
  }

  const phase2Result = handlePhase2MockRoute({
    config,
    path,
    method,
    query,
    params,
    parseBody,
    makeError: makeAxiosError,
    requireAuthUser,
    requireTenantMembership,
  });
  if (phase2Result.matched) {
    return phase2Result.data;
  }

  const phase3Result = handlePhase3MockRoute({
    config,
    path,
    method,
    query,
    params,
    parseBody,
    makeError: makeAxiosError,
    requireAuthUser,
    requireTenantMembership,
  });
  if (phase3Result.matched) {
    return phase3Result.data;
  }

  const phase4Result = handleFinanceMockRoute({
    config,
    path,
    method,
    query,
    params,
    parseBody,
    makeError: makeAxiosError,
    requireAuthUser,
    requireTenantMembership,
  });
  if (phase4Result.matched) {
    return phase4Result.data;
  }

  const phase5Result = handlePhase5MockRoute({
    config,
    path,
    method,
    query,
    params,
    parseBody,
    makeError: makeAxiosError,
    requireAuthUser,
    requireTenantMembership,
  });
  if (phase5Result.matched) {
    return phase5Result.data;
  }

  const phase6Result = handlePhase6MockRoute({
    config,
    path,
    method,
    query,
    params,
    parseBody,
    makeError: makeAxiosError,
    requireAuthUser,
    requireTenantMembership,
  });
  if (phase6Result.matched) {
    return phase6Result.data;
  }

  throw makeAxiosError(config, 404, 'MOCK_ENDPOINT_NOT_FOUND', `Unhandled mock route: ${method} ${path}`);
}
