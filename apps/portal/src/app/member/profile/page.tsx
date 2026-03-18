/**
 * Member profile — view and edit personal information.
 *
 * TODO: Implement via API:
 * - Profile display (name, email, phone, emergency contacts)
 * - Profile editing form
 * - Avatar/photo upload
 * - Dietary restrictions and t-shirt size
 * - Transport mode preference
 */
export default function ProfilePage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">My Profile</h1>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <p className="text-base-content/60">Profile data will be loaded from the API.</p>
        </div>
      </div>
    </div>
  );
}
