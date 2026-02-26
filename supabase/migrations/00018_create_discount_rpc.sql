-- Increment discount code usage atomically
CREATE OR REPLACE FUNCTION increment_discount_code_usage(code_id UUID)
RETURNS void AS $$
BEGIN
  UPDATE discount_codes
  SET current_uses = current_uses + 1
  WHERE id = code_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
