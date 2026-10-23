"use client";

import { useMemo, useState } from "react";

import { useRouter } from "next/navigation";

import type { Result } from "@/lib/errors/result";
import { formatCurrency } from "@/lib/utils";

export interface RentalQueueActions {
  checkoutBike: (rentalId: string, bikeId: string) => Promise<Result<void>>;
  markBikeRentalPaid: (rentalId: string, confirmationNumber: string) => Promise<Result<void>>;
}

interface Rental {
  id: string;
  status: string;
  member: { name: string | null; email: string | null } | null;
  bike_type: { name: string } | null;
  deposit_amount: number | null;
  deposit_paid: boolean | null;
  payment_transaction_id: string | null;
  waiver_signed_at: string | null;
  created_at: string | null;
}

interface InventoryItem {
  id: string;
  bike_id: string;
  status: string;
  bike_type: { name: string } | null;
}

interface RentalQueueProps {
  rentals: Rental[];
  inventory: InventoryItem[];
  actions: RentalQueueActions;
}

export function RentalQueue({ rentals, inventory, actions }: RentalQueueProps) {
  const { checkoutBike, markBikeRentalPaid } = actions;
  const router = useRouter();
  const [selectedBikes, setSelectedBikes] = useState<Record<string, string>>({});
  const [confirmationNumbers, setConfirmationNumbers] = useState<Record<string, string>>({});
  const [loadingCheckoutByRental, setLoadingCheckoutByRental] = useState<Record<string, boolean>>({});
  const [loadingPaymentByRental, setLoadingPaymentByRental] = useState<Record<string, boolean>>({});
  const [paymentErrors, setPaymentErrors] = useState<Record<string, string>>({});
  const [checkoutErrors, setCheckoutErrors] = useState<Record<string, string>>({});

  const availableBikesByType = useMemo(() => {
    const grouped = new Map<string, InventoryItem[]>();
    for (const bike of inventory) {
      if (bike.status !== "available" || !bike.bike_type?.name) {
        continue;
      }
      const existing = grouped.get(bike.bike_type.name);
      if (existing) {
        existing.push(bike);
      } else {
        grouped.set(bike.bike_type.name, [bike]);
      }
    }
    return grouped;
  }, [inventory]);

  async function handleCheckout(rentalId: string) {
    const bikeId = selectedBikes[rentalId];
    if (!bikeId) return;

    setLoadingCheckoutByRental((prev) => ({ ...prev, [rentalId]: true }));
    setCheckoutErrors((prev) => ({ ...prev, [rentalId]: "" }));
    try {
      const result = await checkoutBike(rentalId, bikeId);
      if (result.success) {
        setSelectedBikes((prev) => {
          const next = { ...prev };
          delete next[rentalId];
          return next;
        });
        router.refresh();
      } else {
        setCheckoutErrors((prev) => ({ ...prev, [rentalId]: result.error }));
      }
    } finally {
      setLoadingCheckoutByRental((prev) => ({ ...prev, [rentalId]: false }));
    }
  }

  async function handleMarkPaid(rentalId: string) {
    const confirmationNumber = confirmationNumbers[rentalId]?.trim() ?? "";
    if (!confirmationNumber) {
      setPaymentErrors((prev) => ({ ...prev, [rentalId]: "Enter a confirmation number." }));
      return;
    }

    setLoadingPaymentByRental((prev) => ({ ...prev, [rentalId]: true }));
    setPaymentErrors((prev) => ({ ...prev, [rentalId]: "" }));
    try {
      const result = await markBikeRentalPaid(rentalId, confirmationNumber);
      if (result.success) {
        setConfirmationNumbers((prev) => {
          const next = { ...prev };
          delete next[rentalId];
          return next;
        });
        router.refresh();
      } else {
        setPaymentErrors((prev) => ({ ...prev, [rentalId]: result.error }));
      }
    } finally {
      setLoadingPaymentByRental((prev) => ({ ...prev, [rentalId]: false }));
    }
  }

  const statusClassNames: Record<string, string> = {
    pending_waiver: "badge-warning",
    pending_payment: "badge-info",
    reserved: "badge-primary",
  };

  const statusLabels: Record<string, string> = {
    pending_waiver: "Waiver needed",
    pending_payment: "Payment needed",
    reserved: "Ready for checkout",
  };

  return (
    <div className="overflow-x-auto">
      <table className="table-sm table">
        <thead>
          <tr>
            <th>Member</th>
            <th className="hidden sm:table-cell">Bike Type</th>
            <th>Status</th>
            <th className="hidden md:table-cell">Deposit</th>
            <th>Requested</th>
            <th>Payment</th>
            <th>Assign Bike</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {rentals.map((rental) => {
            const availableBikes =
              rental.status === "reserved" && rental.bike_type?.name
                ? (availableBikesByType.get(rental.bike_type.name) ?? [])
                : [];
            const paymentTransactionId = rental.payment_transaction_id?.startsWith("manual:")
              ? rental.payment_transaction_id.slice("manual:".length)
              : rental.payment_transaction_id;

            return (
              <tr key={rental.id}>
                <td>
                  <div>
                    <div className="font-medium">{rental.member?.name}</div>
                    <div className="text-base-content/60 text-xs">{rental.member?.email}</div>
                    <div className="text-base-content/60 text-xs sm:hidden">{rental.bike_type?.name}</div>
                  </div>
                </td>
                <td className="hidden sm:table-cell">{rental.bike_type?.name}</td>
                <td>
                  <span className={`badge badge-sm ${statusClassNames[rental.status] ?? "badge-neutral"}`}>
                    {statusLabels[rental.status] ?? rental.status}
                  </span>
                </td>
                <td className="hidden md:table-cell">{formatCurrency(rental.deposit_amount ?? 0)}</td>
                <td>
                  {rental.created_at
                    ? new Date(rental.created_at).toLocaleDateString("en-US", {
                        month: "short",
                        day: "numeric",
                      })
                    : "—"}
                </td>
                <td className="min-w-44">
                  {rental.status === "pending_payment" ? (
                    <div className="flex flex-col gap-2">
                      <input
                        type="text"
                        aria-label={`Payment confirmation number for ${rental.member?.name ?? "member"}`}
                        className="input input-bordered input-sm w-full bg-base-200"
                        placeholder="Confirmation #"
                        value={confirmationNumbers[rental.id] ?? ""}
                        onChange={(e) => {
                          setConfirmationNumbers((prev) => ({
                            ...prev,
                            [rental.id]: e.target.value,
                          }));
                          setPaymentErrors((prev) => {
                            if (!prev[rental.id]) return prev;
                            return { ...prev, [rental.id]: "" };
                          });
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-outline btn-primary btn-sm"
                        onClick={() => handleMarkPaid(rental.id)}
                        disabled={loadingPaymentByRental[rental.id] === true}
                      >
                        {loadingPaymentByRental[rental.id] ? "Marking..." : "Mark Paid"}
                      </button>
                    </div>
                  ) : rental.deposit_paid ? (
                    <div>
                      <span className="badge badge-sm badge-success">Paid</span>
                      {paymentTransactionId && (
                        <div className="mt-1 max-w-36 truncate font-mono text-base-content/60 text-xs">
                          {paymentTransactionId}
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="text-base-content/60 text-sm">Pending</span>
                  )}
                  {paymentErrors[rental.id] && <p className="mt-1 text-error text-xs">{paymentErrors[rental.id]}</p>}
                </td>
                <td>
                  {rental.status === "reserved" ? (
                    <>
                      <select
                        aria-label={`Assign bike for ${rental.member?.name ?? "member"}`}
                        className="select select-bordered select-sm w-full max-w-[120px] bg-base-200"
                        value={selectedBikes[rental.id] || ""}
                        onChange={(e) =>
                          setSelectedBikes((prev) => ({
                            ...prev,
                            [rental.id]: e.target.value,
                          }))
                        }
                      >
                        <option value="">Select bike...</option>
                        {availableBikes.map((bike) => (
                          <option key={bike.id} value={bike.id}>
                            {bike.bike_id}
                          </option>
                        ))}
                      </select>
                      {availableBikes.length === 0 && <p className="mt-1 text-error text-xs">No bikes available</p>}
                      {checkoutErrors[rental.id] && (
                        <p className="mt-1 text-error text-xs">{checkoutErrors[rental.id]}</p>
                      )}
                    </>
                  ) : (
                    <span className="text-base-content/50 text-sm">—</span>
                  )}
                </td>
                <td>
                  {rental.status === "reserved" ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => handleCheckout(rental.id)}
                      disabled={!selectedBikes[rental.id] || loadingCheckoutByRental[rental.id] === true}
                    >
                      {loadingCheckoutByRental[rental.id] ? "..." : "Check Out"}
                    </button>
                  ) : (
                    <span className="text-base-content/50 text-sm">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
