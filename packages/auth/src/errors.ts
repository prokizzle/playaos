export class AuthError extends Error {
  constructor(message = "Authentication required") {
    super(message);
    this.name = "AuthError";
  }
}

export class OrgContextError extends AuthError {
  constructor(message = "Organization context required") {
    super(message);
    this.name = "OrgContextError";
  }
}

export class ProfileNotFoundError extends AuthError {
  constructor(message = "Profile not found for this user") {
    super(message);
    this.name = "ProfileNotFoundError";
  }
}
