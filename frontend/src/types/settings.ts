import type { BusinessAddress, BusinessPreferences, BusinessRegistration } from './tenant';

export interface NotificationPreferences {
  emailNotifications: boolean;
  inAppNotifications: boolean;
  orderNotifications: boolean;
  paymentNotifications: boolean;
  employeeNotifications: boolean;
  systemNotifications: boolean;
}

export interface BusinessSettings {
  tenantId: string;
  general: {
    name: string;
    logoUrl?: string;
    description: string;
    category: string;
    email: string;
    phone: string;
    website?: string;
  };
  address: BusinessAddress;
  registration: BusinessRegistration;
  regional: BusinessPreferences;
  notifications: NotificationPreferences;
}

export type UpdateGeneralSettingsPayload = BusinessSettings['general'];
export type UpdateAddressSettingsPayload = BusinessAddress;
export type UpdateTaxSettingsPayload = BusinessRegistration;
export type UpdateRegionalSettingsPayload = BusinessPreferences;
export type UpdateNotificationSettingsPayload = NotificationPreferences;
