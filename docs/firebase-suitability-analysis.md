# Firebase Suitability Analysis: Waffles Admin Portal

**Date:** 2026-01-24  
**Current Stack:** Supabase (PostgreSQL) + Next.js  
**Question:** How well would Firebase handle this app's needs?

---

## Executive Summary

**Verdict: Firebase would be a poor fit for this application (3/10 suitability)**

While Firebase is excellent for many use cases, this app's heavy reliance on **relational data, complex queries, and database-level security** makes it a challenging migration. The app would require significant architectural changes, lose type safety, and face performance/complexity tradeoffs.

**Key Mismatches:**
- ❌ No SQL joins → Requires denormalization or multiple queries
- ❌ No Row Level Security → Must use security rules (less powerful)
- ❌ No database functions/views → Logic moves to Cloud Functions
- ❌ No migrations → Schema evolution becomes implicit
- ❌ No ACID transactions across documents → Payment processing complexity
- ❌ No type generation → Manual type definitions

---

## 1. Current Architecture Analysis

### 1.1 Database Characteristics

**Relational Complexity:**
- **15+ tables** with foreign key relationships
- **Multiple joins** in queries (applications + profiles + referrals)
- **Database views** for complex aggregations (shift eligibility, daily headcounts)
- **Stored functions** for business logic (referral codes, fee calculations)

**Evidence:**
```typescript
// Complex join query (from admin/applications/actions.ts)
const query = supabase
  .from("applications")
  .select(`
    *,
    profile:profiles!applications_user_id_fkey(id, name, email, phone),
    referred_by:profiles!applications_referred_by_user_id_fkey(id, name)
  `)
  .eq("year", new Date().getFullYear());
```

**Security Model:**
- **Row Level Security (RLS)** on all tables
- **Database-level access control** (members see only their data)
- **Helper functions** for role checking (`is_admin()`, `get_current_member_id()`)

**Evidence:**
```sql
-- RLS policy example
CREATE POLICY "applications_read_own" ON applications FOR SELECT
  USING (user_id = auth.uid() OR is_admin());
```

**Schema Evolution:**
- **31 sequential migrations** showing active schema changes
- **Type generation** from database schema (`supabase gen types`)
- **Foreign key constraints** ensure data integrity

---

## 2. Firebase Suitability by Feature

### 2.1 Relational Data & Joins ❌

**Score: 2/10**

**Problem:** Firestore is NoSQL—no joins, no foreign keys, no relational queries.

**Current Pattern:**
```typescript
// Single query with joins
const { data } = await supabase
  .from("applications")
  .select("*, profile:profiles(name, email), referred_by:profiles(name)")
  .eq("year", 2026);
```

**Firebase Equivalent:**
```typescript
// Would require 3+ separate queries
const application = await db.collection("applications")
  .where("year", "==", 2026)
  .get();

// Then fetch related data
const profileIds = application.docs.map(doc => doc.data().user_id);
const profiles = await db.collection("profiles")
  .where(FieldPath.documentId(), "in", profileIds)
  .get();

// Then manually join in code
const joined = application.docs.map(app => ({
  ...app.data(),
  profile: profiles.docs.find(p => p.id === app.data().user_id)?.data()
}));
```

**Impact:**
- **N+1 query problem** for list views
- **Manual joining** in application code (error-prone)
- **Performance degradation** (multiple round trips)
- **Complexity increase** (more code to maintain)

**Alternative: Denormalization**
- Duplicate profile data into applications document
- **Tradeoff:** Data consistency issues, more storage, harder updates

---

### 2.2 Row Level Security (RLS) ⚠️

**Score: 4/10**

**Problem:** Firestore Security Rules are less powerful than PostgreSQL RLS.

**Current Pattern:**
```sql
-- Database enforces: members see only their data
CREATE POLICY "payments_read_own" ON payments FOR SELECT
  USING (user_id = auth.uid() OR is_admin());
```

**Firebase Equivalent:**
```javascript
// Security rules (less flexible)
match /payments/{paymentId} {
  allow read: if request.auth != null && 
    (resource.data.user_id == request.auth.uid || 
     get(/databases/$(database)/documents/profiles/$(request.auth.uid)).data.role == 'admin');
}
```

**Limitations:**
- **No helper functions** like `is_admin()` (must query profile in rule)
- **No complex logic** (can't do subqueries, aggregations)
- **Performance impact** (rules execute on every read)
- **Less maintainable** (rules scattered, harder to test)

**Impact:**
- Security rules become complex and brittle
- Performance degradation (rules check on every query)
- Harder to audit (no centralized policy definitions)

---

### 2.3 Complex Queries & Aggregations ❌

**Score: 2/10**

**Problem:** Firestore has limited query capabilities compared to SQL.

**Current Pattern:**
```sql
-- Database view for shift eligibility
CREATE VIEW member_shift_eligibility AS
SELECT
  m.id AS member_id,
  s.id AS shift_id,
  CASE
    WHEN m.arrival_date <= s.shift_date AND m.departure_date >= s.shift_date 
    THEN true ELSE false
  END AS is_eligible
FROM members m
CROSS JOIN shifts s;
```

**Firebase Equivalent:**
```typescript
// Must fetch all data and compute in code
const members = await db.collection("profiles").where("status", "==", "active").get();
const shifts = await db.collection("shifts").get();

const eligibility = [];
members.forEach(member => {
  shifts.forEach(shift => {
    const isEligible = member.data().arrival_date <= shift.data().shift_date &&
                       member.data().departure_date >= shift.data().shift_date;
    eligibility.push({ member_id: member.id, shift_id: shift.id, is_eligible: isEligible });
  });
});
```

**Limitations:**
- **No CROSS JOIN** equivalent
- **No CASE statements**
- **No aggregations** (must fetch all data)
- **Client-side computation** (slow, expensive)

**Impact:**
- Views become application code (harder to maintain)
- Performance issues (fetching all data)
- Cost increase (reading more documents)

---

### 2.4 Database Functions & Business Logic ❌

**Score: 3/10**

**Problem:** Firestore has no stored procedures or database functions.

**Current Pattern:**
```sql
-- Database function for referral code generation
CREATE OR REPLACE FUNCTION generate_referral_code()
RETURNS TEXT AS $$
  -- Logic in database
$$ LANGUAGE plpgsql;
```

**Firebase Equivalent:**
```typescript
// Must move to Cloud Functions
export const generateReferralCode = functions.https.onCall(async (data, context) => {
  // Logic in Cloud Function
  const code = crypto.randomUUID().slice(0, 8);
  await db.collection("profiles").doc(context.auth.uid).update({ referral_code: code });
  return code;
});
```

**Impact:**
- **More infrastructure** (Cloud Functions vs. database functions)
- **Cold starts** (latency for infrequent functions)
- **Cost increase** (Cloud Functions pricing)
- **Deployment complexity** (separate deployment pipeline)

---

### 2.5 Fee Calculation Logic ⚠️

**Score: 4/10**

**Current Pattern:**
```typescript
// Complex fee calculation with multiple queries
export async function calculateMemberFees(...) {
  // 1. Get fee tier
  const tier = await supabase.from("fee_tiers").select("*").eq("name", tierName).single();
  
  // 2. Get pricing window
  const window = await supabase.from("pricing_windows")
    .eq("fee_tier_id", tier.id)
    .lte("starts_at", paymentDate)
    .gte("ends_at", paymentDate)
    .single();
  
  // 3. Get discount code
  const discount = await supabase.from("discount_codes")
    .eq("code", discountCode)
    .eq("year", year)
    .single();
  
  // 4. Calculate final amount
  return { feeTierId, baseAmount, discountAmount, finalAmount };
}
```

**Firebase Equivalent:**
```typescript
// Would require 3+ separate queries or denormalization
const tier = await db.collection("fee_tiers")
  .where("name", "==", tierName)
  .where("year", "==", year)
  .where("is_active", "==", true)
  .get();

// Then query pricing windows
const windows = await db.collection("pricing_windows")
  .where("fee_tier_id", "==", tier.docs[0].id)
  .get();

// Then query discounts
// ... etc
```

**Impact:**
- **Multiple round trips** (slower)
- **More complex code** (manual joining)
- **Error-prone** (must handle missing data)

---

### 2.6 Transactions & ACID Guarantees ⚠️

**Score: 5/10**

**Problem:** Firestore transactions are limited to a single document or documents in the same collection group.

**Current Pattern:**
```typescript
// Payment processing might need transactions across tables
// (payments, fee_assignments, discount_usage, etc.)
```

**Firebase Limitation:**
- Transactions can only span **documents in the same collection group**
- Cannot transactionally update `payments` + `fee_assignments` + `discount_codes` if they're in different collections
- Must use **eventual consistency** or **Cloud Functions** for cross-collection updates

**Impact:**
- **Data consistency risks** (race conditions)
- **Complexity increase** (must handle partial failures)
- **Need for Cloud Functions** (additional infrastructure)

---

### 2.7 Schema Migrations ❌

**Score: 2/10**

**Problem:** Firestore has no schema—migrations are implicit in code.

**Current Pattern:**
- **31 sequential migrations** with version control
- **Type generation** from schema
- **Rollback capability**

**Firebase Pattern:**
- Schema is **implicit in code**
- **No versioning** (must track in application code)
- **No rollback** (must write migration scripts manually)
- **Type safety** must be maintained manually

**Impact:**
- **Harder to track changes** (no migration history)
- **No type generation** (manual TypeScript definitions)
- **Risk of schema drift** (different environments)

---

### 2.8 Type Safety ❌

**Score: 3/10**

**Current Pattern:**
```typescript
// Types generated from database schema
import type { Database } from "@/types/database";

const { data } = await supabase
  .from("applications")
  .select("*")
  .single();

// data is fully typed as Database['public']['Tables']['applications']['Row']
```

**Firebase Pattern:**
```typescript
// Manual type definitions (must maintain separately)
interface Application {
  id: string;
  user_id: string;
  year: number;
  status: string;
  // ... must manually keep in sync with Firestore
}

const doc = await db.collection("applications").doc(id).get();
const data = doc.data() as Application; // No guarantee types match
```

**Impact:**
- **Type drift** (types can get out of sync)
- **No compile-time safety** (errors at runtime)
- **Manual maintenance** (must update types when schema changes)

---

## 3. What Firebase Does Well ✅

### 3.1 Real-time Subscriptions (Not Needed)

Firebase excels at real-time updates, but this app doesn't need them:
- No live collaboration features
- No real-time notifications (uses email instead)
- Server-side rendering (Next.js) doesn't benefit from real-time

**Score: N/A** (feature not needed)

### 3.2 Authentication

Firebase Auth is comparable to Supabase Auth:
- Both support magic links, OAuth
- Both have similar APIs
- **Minor win for Firebase** (slightly better OAuth providers)

**Score: 8/10** (comparable, slight edge to Firebase)

### 3.3 File Storage

Firebase Storage is comparable to Supabase Storage:
- Both handle file uploads well
- Both have similar APIs
- **Tie**

**Score: 7/10** (comparable)

---

## 4. Migration Effort Estimate

### Code Changes Required

1. **Database Layer** (High effort)
   - Rewrite all 144 `createClient()` calls
   - Replace Supabase queries with Firestore queries
   - Implement manual joining logic
   - **Estimated: 2-3 weeks**

2. **Security Layer** (High effort)
   - Convert 31 RLS policies to Security Rules
   - Implement helper functions in Cloud Functions
   - **Estimated: 1-2 weeks**

3. **Business Logic** (High effort)
   - Move database functions to Cloud Functions
   - Rewrite fee calculation logic
   - Rewrite views as application code
   - **Estimated: 2-3 weeks**

4. **Type Definitions** (Medium effort)
   - Create manual TypeScript interfaces
   - Set up type validation
   - **Estimated: 1 week**

5. **Testing** (High effort)
   - Rewrite all database tests
   - Test security rules
   - **Estimated: 1-2 weeks**

**Total Estimated Effort: 7-11 weeks**

### Infrastructure Changes

- Set up Cloud Functions (new infrastructure)
- Configure Security Rules (new deployment step)
- Set up Firestore indexes (new configuration)
- **Estimated: 1 week**

---

## 5. Cost Comparison

### Current (Supabase)

| Service | Cost |
|---------|------|
| Supabase | $0-25/month (likely free tier) |
| Vercel | $0 (free tier) |
| **Total** | **$0-25/month** |

### Firebase Equivalent

| Service | Cost |
|---------|------|
| Firestore | ~$0.18/100K reads, $0.06/100K writes |
| Cloud Functions | $0.40/million invocations + compute |
| Firebase Auth | Free (up to 50K MAU) |
| Storage | $0.026/GB |
| **Estimated** | **$50-150/month** (with Cloud Functions) |

**Note:** Firebase costs scale with usage. With complex queries requiring multiple reads, costs could be higher.

---

## 6. Recommendation

### ❌ Do Not Migrate to Firebase

**Reasons:**
1. **Poor fit for relational data** - App heavily uses joins, foreign keys, views
2. **Security complexity** - RLS is more powerful than Security Rules
3. **Performance degradation** - Multiple queries instead of joins
4. **Type safety loss** - No automatic type generation
5. **Migration effort** - 7-11 weeks of work
6. **Higher costs** - Cloud Functions + multiple reads
7. **No clear benefits** - App doesn't need Firebase's strengths (real-time, offline)

### ✅ Stick with Supabase

**Why Supabase is a better fit:**
- ✅ **PostgreSQL** - Full SQL power (joins, views, functions)
- ✅ **Row Level Security** - Database-level access control
- ✅ **Type generation** - Automatic TypeScript types
- ✅ **Migrations** - Version-controlled schema changes
- ✅ **Server actions** - No need for Cloud Functions
- ✅ **Lower cost** - Free tier likely sufficient
- ✅ **Better DX** - Simpler, more maintainable code

### Alternative: If You Must Use Firebase

If you're committed to Firebase, consider:
1. **Heavy denormalization** - Duplicate data to avoid joins
2. **Cloud Functions** - Move all business logic to functions
3. **Accept tradeoffs** - Weaker type safety, more complex code, higher costs
4. **Hybrid approach** - Use Firebase for auth/storage, keep PostgreSQL for data

But this defeats the purpose of using Firebase and adds complexity.

---

## 7. Conclusion

Firebase is an excellent platform for many applications, but **this app is not one of them**. The Waffles Admin Portal's architecture is built around relational data, complex queries, and database-level security—all areas where PostgreSQL (via Supabase) excels and Firestore struggles.

**Final Score: 3/10** - Firebase would work, but with significant compromises in code quality, performance, type safety, and maintainability.

**Recommendation:** Continue with Supabase. It's the right tool for this job.

---

## Appendix: Feature Comparison Matrix

| Feature | Supabase (PostgreSQL) | Firebase (Firestore) | Winner |
|---------|----------------------|---------------------|--------|
| **Relational Queries** | ✅ Full SQL joins | ❌ No joins | Supabase |
| **Row Level Security** | ✅ Database-level policies | ⚠️ Security Rules (less powerful) | Supabase |
| **Database Functions** | ✅ Stored procedures | ❌ Must use Cloud Functions | Supabase |
| **Views** | ✅ SQL views | ❌ Must compute in code | Supabase |
| **Transactions** | ✅ ACID across tables | ⚠️ Limited to collection groups | Supabase |
| **Migrations** | ✅ Version-controlled | ❌ Implicit in code | Supabase |
| **Type Generation** | ✅ Auto-generated from schema | ❌ Manual definitions | Supabase |
| **Real-time** | ✅ Subscriptions available | ✅ Real-time (not needed) | Tie |
| **Auth** | ✅ Magic links, OAuth | ✅ Slightly better OAuth | Firebase (minor) |
| **File Storage** | ✅ Similar API | ✅ Similar API | Tie |
| **Cost** | ✅ $0-25/month | ⚠️ $50-150/month | Supabase |
| **Developer Experience** | ✅ SQL, familiar | ⚠️ NoSQL, different paradigm | Supabase |

**Overall: Supabase wins 9/12 categories**
