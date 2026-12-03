type Table<
  Row extends Record<string, unknown>,
  Insert extends Record<string, unknown>,
  Update extends Record<string, unknown> = Partial<Insert>,
> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

export type RoomStatus = "lobby" | "playing" | "finished";
export type RoundStatus = "picking" | "revealed" | "done";

export type Database = {
  public: {
    Tables: {
      admins: Table<{ user_id: string }, { user_id: string }>;
      odai: Table<
        {
          id: string;
          title: string;
          options: string[];
          created_at: string;
          updated_at: string;
        },
        {
          id?: string;
          title: string;
          options: string[];
          created_at?: string;
          updated_at?: string;
        }
      >;
      rooms: Table<
        {
          id: string;
          code: string;
          host_user_id: string;
          status: RoomStatus;
          created_at: string;
        },
        {
          id?: string;
          code: string;
          host_user_id: string;
          status?: RoomStatus;
          created_at?: string;
        }
      >;
      players: Table<
        {
          id: string;
          room_id: string;
          user_id: string;
          name: string;
          seat: number;
          is_active: boolean;
        },
        {
          id?: string;
          room_id: string;
          user_id?: string;
          name: string;
          seat: number;
          is_active?: boolean;
        }
      >;
      rounds: Table<
        {
          id: string;
          room_id: string;
          number: number;
          setter_player_id: string;
          odai_id: string | null;
          title: string;
          options: string[];
          status: RoundStatus;
          created_at: string;
        },
        {
          id?: string;
          room_id: string;
          number: number;
          setter_player_id: string;
          odai_id?: string | null;
          title: string;
          options: string[];
          status?: RoundStatus;
          created_at?: string;
        }
      >;
      picks: Table<
        {
          round_id: string;
          player_id: string;
          user_id: string;
          ranking: number[];
        },
        {
          round_id: string;
          player_id: string;
          user_id?: string;
          ranking: number[];
        }
      >;
      pick_flags: Table<
        {
          round_id: string;
          player_id: string;
          room_id: string;
          submitted: boolean;
        },
        {
          round_id: string;
          player_id: string;
          room_id: string;
          submitted?: boolean;
        }
      >;
    };
    Views: Record<string, never>;
    Functions: {
      deactivate_room_player: {
        Args: { target_player_id: string };
        Returns: undefined;
      };
      reactivate_room_player: {
        Args: Record<string, never>;
        Returns: undefined;
      };
      reset_own_pick: {
        Args: { target_round_id: string };
        Returns: undefined;
      };
      admin_delete_room_history: {
        Args: { target_room_id: string };
        Returns: undefined;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];
