import { useEffect, useState } from "react";
import {
  getClinicMedicalProfile,
  type ClinicMedicalProfileView,
} from "../api/clinic-api";

export function useClinicMedicalProfile() {
  const [profile, setProfile] = useState<ClinicMedicalProfileView>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    void getClinicMedicalProfile()
      .then((next) => {
        if (!cancelled) {
          setProfile(next);
          setError(undefined);
        }
      })
      .catch((requestError: unknown) => {
        if (cancelled) return;
        setProfile(undefined);
        setError(
          requestError instanceof Error
            ? requestError.message
            : "诊所医学类型读取失败",
        );
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { profile, error };
}
