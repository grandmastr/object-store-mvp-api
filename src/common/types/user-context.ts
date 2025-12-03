export interface AuthUser {
  userId: string;
  orgId: string;
  email: string;
  name: string;
  role: 'USER' | 'ADMIN';
  sessionId: string;
}
