export type CustomerStatus = "ACTIVE" | "DISABLED";

/** A customer account as the admin sees it. */
export type CustomerDto = {
  id: string;
  email: string;
  displayName: string;
  creditLimitCents: number;
  status: CustomerStatus;
  /** True once the invited person has signed in with Google. */
  hasSignedIn: boolean;
  createdAt: Date;
};

/** The customer account behind a signed-in user. */
export type LinkedCustomer = {
  id: string;
  displayName: string;
  status: CustomerStatus;
  creditLimitCents: number;
};
