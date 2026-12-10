export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.18";
  };
  public: {
    Tables: {
      app_settings: {
        Row: {
          id: boolean;
          require_email_confirmation: boolean;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          id?: boolean;
          require_email_confirmation?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: {
          id?: boolean;
          require_email_confirmation?: boolean;
          updated_at?: string;
          updated_by?: string | null;
        };
        Relationships: [];
      };
      merchant_notifications: {
        Row: {
          created_at: string;
          error: string | null;
          id: string;
          kind: string;
          merchant_id: string;
          recipient: string;
          review_round: number;
          status: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          error?: string | null;
          id?: string;
          kind: string;
          merchant_id: string;
          recipient: string;
          review_round: number;
          status?: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          error?: string | null;
          id?: string;
          kind?: string;
          merchant_id?: string;
          recipient?: string;
          review_round?: number;
          status?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "merchant_notifications_merchant_id_fkey";
            columns: ["merchant_id"];
            isOneToOne: false;
            referencedRelation: "merchants";
            referencedColumns: ["id"];
          },
        ];
      };
      merchants: {
        Row: {
          approved: boolean;
          categories: string[];
          email: string;
          id: string;
          joined_at: string;
          owner_name: string;
          owner_user_id: string | null;
          review_round: number;
          review_status: string;
          reviewed_at: string | null;
          status: Database["public"]["Enums"]["account_status"];
        };
        Insert: {
          approved?: boolean;
          categories?: string[];
          email: string;
          id: string;
          joined_at?: string;
          owner_name: string;
          owner_user_id?: string | null;
          review_round?: number;
          review_status?: string;
          reviewed_at?: string | null;
          status?: Database["public"]["Enums"]["account_status"];
        };
        Update: {
          approved?: boolean;
          categories?: string[];
          email?: string;
          id?: string;
          joined_at?: string;
          owner_name?: string;
          owner_user_id?: string | null;
          review_round?: number;
          review_status?: string;
          reviewed_at?: string | null;
          status?: Database["public"]["Enums"]["account_status"];
        };
        Relationships: [];
      };
      order_events: {
        Row: {
          changed_by: string | null;
          created_at: string;
          id: string;
          order_id: string;
          order_item_id: string | null;
          status: string;
        };
        Insert: {
          changed_by?: string | null;
          created_at?: string;
          id?: string;
          order_id: string;
          order_item_id?: string | null;
          status: string;
        };
        Update: {
          changed_by?: string | null;
          created_at?: string;
          id?: string;
          order_id?: string;
          order_item_id?: string | null;
          status?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_events_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "order_events_order_item_id_fkey";
            columns: ["order_item_id"];
            isOneToOne: false;
            referencedRelation: "order_items";
            referencedColumns: ["id"];
          },
        ];
      };
      order_items: {
        Row: {
          id: string;
          image: string;
          merchant_id: string;
          merchant_name: string;
          name: string;
          order_id: string;
          price: number;
          product_id: string;
          quantity: number;
          status: Database["public"]["Enums"]["order_item_status"];
          updated_at: string;
        };
        Insert: {
          id?: string;
          image: string;
          merchant_id: string;
          merchant_name: string;
          name: string;
          order_id: string;
          price: number;
          product_id: string;
          quantity: number;
          status?: Database["public"]["Enums"]["order_item_status"];
          updated_at?: string;
        };
        Update: {
          id?: string;
          image?: string;
          merchant_id?: string;
          merchant_name?: string;
          name?: string;
          order_id?: string;
          price?: number;
          product_id?: string;
          quantity?: number;
          status?: Database["public"]["Enums"]["order_item_status"];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "orders";
            referencedColumns: ["id"];
          },
        ];
      };
      orders: {
        Row: {
          created_at: string;
          customer: Json;
          id: string;
          shipping: number;
          status: Database["public"]["Enums"]["order_status"];
          subtotal: number;
          total: number;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          customer: Json;
          id: string;
          shipping: number;
          status?: Database["public"]["Enums"]["order_status"];
          subtotal: number;
          total: number;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          customer?: Json;
          id?: string;
          shipping?: number;
          status?: Database["public"]["Enums"]["order_status"];
          subtotal?: number;
          total?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      products: {
        Row: {
          approval_note: string | null;
          approval_status: string;
          category: string;
          created_at: string;
          description: string;
          featured: boolean;
          id: string;
          image: string;
          images: string[];
          merchant_id: string;
          name: string;
          original_price: number | null;
          price: number;
          rating: number;
          review_count: number;
          reviewed_at: string | null;
          reviewed_by: string | null;
          sku: string;
          source: string;
          status: Database["public"]["Enums"]["product_status"];
          stock: number;
          submitted_at: string | null;
          tags: string[];
        };
        Insert: {
          approval_note?: string | null;
          approval_status?: string;
          category: string;
          created_at?: string;
          description: string;
          featured?: boolean;
          id?: string;
          image: string;
          images?: string[];
          merchant_id: string;
          name: string;
          original_price?: number | null;
          price: number;
          rating?: number;
          review_count?: number;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          sku: string;
          source?: string;
          status?: Database["public"]["Enums"]["product_status"];
          stock?: number;
          submitted_at?: string | null;
          tags?: string[];
        };
        Update: {
          approval_note?: string | null;
          approval_status?: string;
          category?: string;
          created_at?: string;
          description?: string;
          featured?: boolean;
          id?: string;
          image?: string;
          images?: string[];
          merchant_id?: string;
          name?: string;
          original_price?: number | null;
          price?: number;
          rating?: number;
          review_count?: number;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          sku?: string;
          source?: string;
          status?: Database["public"]["Enums"]["product_status"];
          stock?: number;
          submitted_at?: string | null;
          tags?: string[];
        };
        Relationships: [
          {
            foreignKeyName: "products_merchant_id_fkey";
            columns: ["merchant_id"];
            isOneToOne: false;
            referencedRelation: "merchants";
            referencedColumns: ["id"];
          },
        ];
      };
      profiles: {
        Row: {
          created_at: string;
          display_name: string;
          email: string;
          id: string;
          preferences: Json;
          preferred_language: string | null;
        };
        Insert: {
          created_at?: string;
          display_name?: string;
          email?: string;
          id: string;
          preferences?: Json;
          preferred_language?: string | null;
        };
        Update: {
          created_at?: string;
          display_name?: string;
          email?: string;
          id?: string;
          preferences?: Json;
          preferred_language?: string | null;
        };
        Relationships: [];
      };
      stores: {
        Row: {
          city: string;
          description: string;
          email: string;
          is_main: boolean;
          logo: string;
          merchant_id: string;
          name: string;
          phone: string;
          status: Database["public"]["Enums"]["account_status"];
        };
        Insert: {
          city?: string;
          description?: string;
          email?: string;
          is_main?: boolean;
          logo?: string;
          merchant_id: string;
          name: string;
          phone?: string;
          status?: Database["public"]["Enums"]["account_status"];
        };
        Update: {
          city?: string;
          description?: string;
          email?: string;
          is_main?: boolean;
          logo?: string;
          merchant_id?: string;
          name?: string;
          phone?: string;
          status?: Database["public"]["Enums"]["account_status"];
        };
        Relationships: [
          {
            foreignKeyName: "stores_merchant_id_fkey";
            columns: ["merchant_id"];
            isOneToOne: true;
            referencedRelation: "merchants";
            referencedColumns: ["id"];
          },
        ];
      };
      user_roles: {
        Row: {
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
      wishlists: {
        Row: {
          added_at: string;
          product_id: string;
          user_id: string;
        };
        Insert: {
          added_at?: string;
          product_id: string;
          user_id: string;
        };
        Update: {
          added_at?: string;
          product_id?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "wishlists_product_id_fkey";
            columns: ["product_id"];
            isOneToOne: false;
            referencedRelation: "products";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      admin_merchant_emails: {
        Args: never;
        Returns: {
          email: string;
          merchant_id: string;
        }[];
      };
      admin_review_merchant: {
        Args: { _decision: string; _merchant_id: string };
        Returns: string;
      };
      admin_set_order_status: {
        Args: {
          _order_id: string;
          _status: Database["public"]["Enums"]["order_status"];
        };
        Returns: undefined;
      };
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      manage_user_role: {
        Args: {
          new_role: Database["public"]["Enums"]["app_role"];
          target_user: string;
        };
        Returns: undefined;
      };
      order_has_my_items: { Args: { _order_id: string }; Returns: boolean };
      owns_merchant: { Args: { _merchant_id: string }; Returns: boolean };
      place_order: { Args: { _customer: Json; _items: Json }; Returns: string };
      recompute_order_status: {
        Args: { _order_id: string };
        Returns: undefined;
      };
      set_order_item_status: {
        Args: {
          _item_id: string;
          _status: Database["public"]["Enums"]["order_item_status"];
        };
        Returns: undefined;
      };
      signup_requires_email_confirmation: { Args: never; Returns: boolean };
    };
    Enums: {
      account_status: "active" | "suspended";
      app_role: "admin" | "merchant" | "customer";
      order_item_status:
        "pending" | "approved" | "processing" | "shipped" | "delivered" | "rejected" | "cancelled";
      order_status: "pending" | "processing" | "shipped" | "delivered" | "cancelled";
      product_status: "active" | "draft";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      account_status: ["active", "suspended"],
      app_role: ["admin", "merchant", "customer"],
      order_item_status: [
        "pending",
        "approved",
        "processing",
        "shipped",
        "delivered",
        "rejected",
        "cancelled",
      ],
      order_status: ["pending", "processing", "shipped", "delivered", "cancelled"],
      product_status: ["active", "draft"],
    },
  },
} as const;
