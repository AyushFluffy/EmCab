-- Service categories from the EmCab design (prices in INR). Safe to re-run.
USE emcab;

INSERT INTO service_categories
  (code, name, description, base_fare, per_km, per_min, min_fare, max_fare, avg_speed_kmh, sort_order, for_pets)
VALUES
  ('FIRST_AID_BIKE', 'First-Aid Bike', 'Fastest responder on two wheels with a first-aid kit. No patient transport.', 350, 0, 0, 350, 350, 30, 1, 0),
  ('MINI_VAN', 'Mini Van Ambulance', 'Basic life support van for stable patients.', 1200, 40, 5, 1500, 2500, 35, 2, 0),
  ('MID_SIZE', 'Mid-Size Ambulance', 'Oxygen, stretcher and trained paramedic.', 2500, 60, 8, 3000, 5000, 35, 3, 0),
  ('FULL_SCALE', 'Full-Scale Ambulance', 'Advanced life support / ICU-on-wheels.', 4000, 120, 15, 5000, 15000, 35, 4, 0),
  ('PET_AUTO', 'Pet Auto', 'Auto-rickshaw for a dog or cat going to the vet. You ride along.', 60, 18, 1, 120, 800, 25, 5, 1),
  ('PET_AMBULANCE', 'Pet Ambulance', 'Van with a pet stretcher, carrier and oxygen for a hurt or very sick pet. You ride along.', 600, 30, 4, 800, 3000, 35, 6, 1)
ON DUPLICATE KEY UPDATE code = code;
