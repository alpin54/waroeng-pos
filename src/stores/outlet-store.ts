import { create } from "zustand"
import { persist } from "zustand/middleware"

type OutletStore = {
  selectedOutletId: string | null
  setSelectedOutletId: (id: string | null) => void
}

export const useOutletStore = create<OutletStore>()(
  persist(
    (set) => ({
      selectedOutletId: null,
      setSelectedOutletId: (id) => set({ selectedOutletId: id }),
    }),
    { name: "waroeng-pos-selected-outlet" }
  )
)
