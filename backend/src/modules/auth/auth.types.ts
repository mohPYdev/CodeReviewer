/** The authenticated user as exposed to the rest of the app. Never includes credentials. */
export type AuthUser = {
  id: number;
  email: string;
  displayName: string;
  createdAt: string;
};

export type Session = {
  token: string;
  expiresAt: Date;
};
