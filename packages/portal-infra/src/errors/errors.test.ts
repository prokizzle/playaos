import { describe, expect, it } from "vitest";

import {
  ActionError,
  AuthError,
  ConflictError,
  EventReadOnlyError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "./errors";

describe("Error classes", () => {
  describe("ActionError", () => {
    it("creates error with message, code, and extra", () => {
      const error = new ActionError("Test error", "DATABASE", { query: "SELECT" });

      expect(error.message).toBe("Test error");
      expect(error.code).toBe("DATABASE");
      expect(error.extra).toEqual({ query: "SELECT" });
      expect(error.name).toBe("ActionError");
      expect(error).toBeInstanceOf(Error);
    });
  });

  describe("AuthError", () => {
    it("creates with default message", () => {
      const error = new AuthError();

      expect(error.message).toBe("Not authenticated");
      expect(error.code).toBe("AUTH_REQUIRED");
    });

    it("creates with custom message", () => {
      const error = new AuthError("Session expired");

      expect(error.message).toBe("Session expired");
      expect(error.code).toBe("AUTH_REQUIRED");
    });
  });

  describe("ForbiddenError", () => {
    it("creates with default message", () => {
      const error = new ForbiddenError();

      expect(error.message).toBe("Permission denied");
      expect(error.code).toBe("FORBIDDEN");
    });
  });

  describe("EventReadOnlyError", () => {
    it("is a ForbiddenError with its own code and the read-only message", () => {
      const error = new EventReadOnlyError();

      expect(error).toBeInstanceOf(ForbiddenError);
      expect(error).toBeInstanceOf(ActionError);
      expect(error.message).toBe("This event is archived and read-only");
      expect(error.message).toBe(EventReadOnlyError.MESSAGE);
      expect(error.code).toBe("EVENT_READ_ONLY");
    });
  });

  describe("NotFoundError", () => {
    it("creates with resource name only", () => {
      const error = new NotFoundError("Shelter");

      expect(error.message).toBe("Shelter not found");
      expect(error.code).toBe("NOT_FOUND");
    });

    it("creates with resource name and id", () => {
      const error = new NotFoundError("Shelter", "abc-123");

      expect(error.message).toBe("Shelter not found: abc-123");
      expect(error.code).toBe("NOT_FOUND");
    });
  });

  describe("ConflictError", () => {
    it("creates with message", () => {
      const error = new ConflictError("Shelter is at capacity");

      expect(error.message).toBe("Shelter is at capacity");
      expect(error.code).toBe("CONFLICT");
    });
  });

  describe("ValidationError", () => {
    it("creates with message only", () => {
      const error = new ValidationError("Invalid input");

      expect(error.message).toBe("Invalid input");
      expect(error.code).toBe("VALIDATION");
      expect(error.fields).toBeUndefined();
    });

    it("creates with field errors", () => {
      const error = new ValidationError("Validation failed", {
        email: "Invalid email format",
        name: "Required",
      });

      expect(error.message).toBe("Validation failed");
      expect(error.code).toBe("VALIDATION");
      expect(error.fields).toEqual({
        email: "Invalid email format",
        name: "Required",
      });
    });
  });
});
