export interface BikeType {
  id: string;
  name: string;
  description: string;
  available: number;
}

export type BikeRentalStatus = 'pending' | 'active' | 'returned' | 'cancelled';

export interface BikeRental {
  id: string;
  bikeType: string;
  bikeNumber: string | null;
  pickupLocation: string | null;
  returnInstructions: string | null;
  status: BikeRentalStatus;
}

export interface BikeResponse {
  rental: BikeRental | null;
  bikeTypes: BikeType[];
}

export interface RequestBikeRentalResponse {
  success: true;
  rentalId: string;
}
