# Decision: Preserve the current companion during workspace import

[ADR-127](../../../../docs/decisions/127-wafflecamp-mobile-workspace.md) owns the repository/tooling transition, SDK compatibility, history/provenance and rollback. Import current source main 9f1da34, including existing API migration and maintenance implementation. Native production auth/backend acceptance remains separately controlled by the source migration ledger.

Root pnpm and CI replace standalone npm/workflow ownership. Root release workflows are manual; app-local aliases, native mocks and SDK React are retained. No internal domain/database package becomes a native dependency.

## Related

- [App intent](../intent/project-intent.md)
- [Verification decision](008-verification-and-release.md)
- [Migration boundary](009-migration-and-discovery-retirement.md)
- [Root decision](../../../../context/decisions/064-wafflecamp-mobile-workspace.md)
- [Consumer isolation](../../../../context/knowledge/patterns/camp-consumer-isolation.md)
