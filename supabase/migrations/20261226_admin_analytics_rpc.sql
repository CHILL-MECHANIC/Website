-- Admin analytics aggregation. Called only by the service role after the API verifies an admin.
-- Does not change booking rows, booking workflow, or row-level security policies.

CREATE INDEX IF NOT EXISTS idx_bookings_created_at ON public.bookings (created_at);
CREATE INDEX IF NOT EXISTS idx_bookings_completed_at ON public.bookings (completed_at);
CREATE INDEX IF NOT EXISTS idx_bookings_cancelled_at ON public.bookings (cancelled_at);
CREATE INDEX IF NOT EXISTS idx_bookings_assigned_at ON public.bookings (assigned_at);
CREATE INDEX IF NOT EXISTS idx_bookings_status_technician ON public.bookings (status, technician_id);
CREATE INDEX IF NOT EXISTS idx_booking_items_booking_id ON public.booking_items (booking_id);
CREATE INDEX IF NOT EXISTS idx_payments_booking_status ON public.payments (booking_id, status);

CREATE OR REPLACE FUNCTION public.admin_analytics(
  p_from timestamptz,
  p_to timestamptz,
  p_prev_from timestamptz,
  p_prev_to timestamptz,
  p_month_start timestamptz,
  p_month_end timestamptz,
  p_prev_month_start timestamptz,
  p_technician_id uuid DEFAULT NULL,
  p_service_type text DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_trend text DEFAULT 'month'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  result jsonb;
BEGIN
  WITH scoped AS (
    SELECT
      b.id,
      b.user_id,
      b.status,
      b.payment_status,
      COALESCE(b.final_amount, 0) AS final_amount,
      b.technician_id,
      b.created_at,
      b.updated_at,
      b.assigned_at,
      b.completed_at,
      b.cancelled_at,
      b.collected_amount,
      CASE WHEN b.status = 'completed' THEN COALESCE(b.completed_at, b.updated_at) END AS completed_ts,
      CASE WHEN b.status = 'cancelled' THEN COALESCE(b.cancelled_at, b.updated_at) END AS cancelled_ts,
      CASE WHEN b.technician_id IS NOT NULL THEN COALESCE(b.assigned_at, b.created_at) END AS assigned_ts
    FROM public.bookings b
    WHERE (p_technician_id IS NULL OR b.technician_id = p_technician_id)
      AND (
        p_status IS NULL OR p_status IN ('', 'all')
        OR (p_status = 'assigned' AND b.status IN ('assigned', 'accepted'))
        OR b.status = p_status
      )
      AND (
        p_service_type IS NULL OR p_service_type IN ('', 'all')
        OR EXISTS (
          SELECT 1
          FROM public.booking_items bi
          LEFT JOIN LATERAL (
            SELECT s.service_type
            FROM public.services s
            WHERE s.name = bi.service_name
            ORDER BY s.created_at DESC
            LIMIT 1
          ) svc ON true
          WHERE bi.booking_id = b.id
            AND COALESCE(svc.service_type, 'other') = p_service_type
        )
      )
  ),
  pay AS (
    SELECT
      booking_id,
      SUM(COALESCE(amount, 0) - COALESCE(refund_amount, 0)) AS collected
    FROM public.payments
    WHERE booking_id IS NOT NULL
      AND status IN ('paid', 'partially_refunded', 'refunded')
    GROUP BY booking_id
  ),
  money AS (
    SELECT
      s.*,
      CASE
        WHEN pay.booking_id IS NOT NULL THEN COALESCE(pay.collected, 0)
        WHEN s.payment_status = 'refunded' THEN 0
        WHEN s.payment_status = 'paid' THEN COALESCE(s.collected_amount, s.final_amount, 0)
        ELSE COALESCE(s.collected_amount, 0)
      END AS collected
    FROM scoped s
    LEFT JOIN pay ON pay.booking_id = s.id
  ),
  created_now AS (
    SELECT * FROM money WHERE created_at >= p_from AND created_at < p_to
  ),
  created_prev AS (
    SELECT * FROM money WHERE created_at >= p_prev_from AND created_at < p_prev_to
  ),
  completed_now AS (
    SELECT * FROM money
    WHERE status = 'completed'
      AND payment_status IS DISTINCT FROM 'refunded'
      AND completed_ts >= p_from AND completed_ts < p_to
  ),
  completed_prev AS (
    SELECT * FROM money
    WHERE status = 'completed'
      AND payment_status IS DISTINCT FROM 'refunded'
      AND completed_ts >= p_prev_from AND completed_ts < p_prev_to
  ),
  cancelled_now AS (
    SELECT * FROM money WHERE status = 'cancelled' AND cancelled_ts >= p_from AND cancelled_ts < p_to
  ),
  cancelled_prev AS (
    SELECT * FROM money WHERE status = 'cancelled' AND cancelled_ts >= p_prev_from AND cancelled_ts < p_prev_to
  ),
  completed_month AS (
    SELECT * FROM money
    WHERE status = 'completed'
      AND payment_status IS DISTINCT FROM 'refunded'
      AND completed_ts >= p_month_start AND completed_ts < p_month_end
  ),
  completed_prev_month AS (
    SELECT * FROM money
    WHERE status = 'completed'
      AND payment_status IS DISTINCT FROM 'refunded'
      AND completed_ts >= p_prev_month_start AND completed_ts < p_month_start
  ),
  month_bounds AS (
    SELECT generate_series(
      date_trunc('month', (p_from AT TIME ZONE 'Asia/Kolkata') - interval '1 month'),
      date_trunc('month', ((p_to - interval '1 second') AT TIME ZONE 'Asia/Kolkata')),
      interval '1 month'
    ) AS month_start
  ),
  month_revenue AS (
    SELECT
      to_char(mb.month_start, 'YYYY-MM') AS month,
      COALESCE(SUM(c.final_amount), 0) AS revenue,
      COUNT(c.id) AS bookings,
      COALESCE(SUM(c.collected), 0) AS collected
    FROM month_bounds mb
    LEFT JOIN money c
      ON c.status = 'completed'
     AND c.payment_status IS DISTINCT FROM 'refunded'
     AND c.completed_ts >= (mb.month_start AT TIME ZONE 'Asia/Kolkata')
     AND c.completed_ts < ((mb.month_start + interval '1 month') AT TIME ZONE 'Asia/Kolkata')
    GROUP BY mb.month_start
  ),
  month_chart AS (
    SELECT
      month,
      revenue,
      bookings,
      collected,
      LAG(revenue) OVER (ORDER BY month) AS previous_revenue
    FROM month_revenue
  ),
  trend_rows AS (
    SELECT
      CASE
        WHEN p_trend = 'week' THEN to_char(date_trunc('week', completed_ts AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD')
        ELSE to_char(completed_ts AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM')
      END AS period,
      SUM(final_amount) AS revenue,
      COUNT(*) AS bookings
    FROM completed_now
    GROUP BY 1
  ),
  tech_assigned AS (
    SELECT technician_id, id, status
    FROM money
    WHERE technician_id IS NOT NULL
      AND assigned_ts >= p_from AND assigned_ts < p_to
  ),
  tech_completed AS (
    SELECT technician_id, id, final_amount
    FROM money
    WHERE technician_id IS NOT NULL
      AND status = 'completed'
      AND payment_status IS DISTINCT FROM 'refunded'
      AND completed_ts >= p_from AND completed_ts < p_to
  ),
  tech_cancelled AS (
    SELECT technician_id, id
    FROM money
    WHERE technician_id IS NOT NULL
      AND status = 'cancelled'
      AND cancelled_ts >= p_from AND cancelled_ts < p_to
  ),
  tech_ids AS (
    SELECT technician_id FROM tech_assigned
    UNION
    SELECT technician_id FROM tech_completed
    UNION
    SELECT technician_id FROM tech_cancelled
  ),
  tech_stats AS (
    SELECT
      t.technician_id AS id,
      COALESCE(tech.name, 'Unknown technician') AS name,
      COALESCE(a.assigned, 0) AS assigned,
      COALESCE(c.completed, 0) AS completed,
      COALESCE(a.pending, 0) AS pending,
      COALESCE(x.cancelled, 0) AS cancelled,
      CASE WHEN COALESCE(a.assigned, 0) = 0 THEN 0 ELSE (COALESCE(a.completed_assigned, 0)::numeric / a.assigned) * 100 END AS completion_pct,
      CASE WHEN COALESCE(a.assigned, 0) = 0 THEN 0 ELSE (COALESCE(a.cancelled_assigned, 0)::numeric / a.assigned) * 100 END AS cancellation_pct,
      COALESCE(c.revenue, 0) AS revenue,
      CASE WHEN COALESCE(c.completed, 0) = 0 THEN 0 ELSE COALESCE(c.revenue, 0)::numeric / c.completed END AS avg_ticket
    FROM tech_ids t
    LEFT JOIN public.technicians tech ON tech.id = t.technician_id
    LEFT JOIN (
      SELECT
        technician_id,
        COUNT(*) AS assigned,
        COUNT(*) FILTER (WHERE status = 'completed') AS completed_assigned,
        COUNT(*) FILTER (WHERE status = 'cancelled') AS cancelled_assigned,
        COUNT(*) FILTER (WHERE status NOT IN ('completed', 'cancelled')) AS pending
      FROM tech_assigned
      GROUP BY technician_id
    ) a ON a.technician_id = t.technician_id
    LEFT JOIN (
      SELECT technician_id, COUNT(*) AS completed, SUM(final_amount) AS revenue
      FROM tech_completed
      GROUP BY technician_id
    ) c ON c.technician_id = t.technician_id
    LEFT JOIN (
      SELECT technician_id, COUNT(*) AS cancelled
      FROM tech_cancelled
      GROUP BY technician_id
    ) x ON x.technician_id = t.technician_id
  ),
  ranked AS (
    SELECT *, ROW_NUMBER() OVER (ORDER BY revenue DESC, name ASC) AS rank
    FROM tech_stats
  ),
  matrix AS (
    SELECT technician_id, month,
      SUM(assigned) AS assigned,
      SUM(completed) AS completed,
      SUM(cancelled) AS cancelled,
      SUM(pending) AS pending,
      SUM(revenue) AS revenue
    FROM (
      SELECT technician_id, to_char(assigned_ts AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month,
        1 AS assigned, 0 AS completed, 0 AS cancelled,
        CASE WHEN status NOT IN ('completed', 'cancelled') THEN 1 ELSE 0 END AS pending,
        0 AS revenue
      FROM money
      WHERE technician_id IS NOT NULL AND assigned_ts >= p_from AND assigned_ts < p_to
      UNION ALL
      SELECT technician_id, to_char(completed_ts AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM'),
        0, 1, 0, 0, final_amount
      FROM money
      WHERE technician_id IS NOT NULL
        AND status = 'completed'
        AND payment_status IS DISTINCT FROM 'refunded'
        AND completed_ts >= p_from AND completed_ts < p_to
      UNION ALL
      SELECT technician_id, to_char(cancelled_ts AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM'),
        0, 0, 1, 0, 0
      FROM money
      WHERE technician_id IS NOT NULL
        AND status = 'cancelled'
        AND cancelled_ts >= p_from AND cancelled_ts < p_to
    ) events
    GROUP BY technician_id, month
  ),
  service_lines AS (
    SELECT
      COALESCE(svc.service_type, 'other') AS category,
      c.id AS booking_id,
      COALESCE(bi.price, 0) * COALESCE(bi.quantity, 1) AS line_revenue,
      COALESCE(bi.quantity, 1) AS qty
    FROM completed_now c
    JOIN public.booking_items bi ON bi.booking_id = c.id
    LEFT JOIN LATERAL (
      SELECT s.service_type
      FROM public.services s
      WHERE s.name = bi.service_name
      ORDER BY s.created_at DESC
      LIMIT 1
    ) svc ON true
    WHERE p_service_type IS NULL OR p_service_type IN ('', 'all')
       OR COALESCE(svc.service_type, 'other') = p_service_type
  ),
  first_booking AS (
    SELECT user_id, MIN(created_at) AS first_at
    FROM public.bookings
    GROUP BY user_id
  ),
  customer_ids AS (
    SELECT DISTINCT user_id FROM created_now
  ),
  efficiency AS (
    SELECT
      AVG(EXTRACT(EPOCH FROM (assigned_at - created_at)) / 3600.0)
        FILTER (WHERE assigned_at IS NOT NULL AND assigned_at >= created_at) AS avg_assign_hours,
      AVG(EXTRACT(EPOCH FROM (completed_at - assigned_at)) / 3600.0)
        FILTER (WHERE completed_at IS NOT NULL AND assigned_at IS NOT NULL AND completed_at >= assigned_at) AS avg_complete_hours
    FROM completed_now
  )
  SELECT jsonb_build_object(
    'timezone', 'Asia/Kolkata',
    'kpis', jsonb_build_object(
      'revenue', COALESCE((SELECT SUM(final_amount) FROM completed_now), 0),
      'previousRevenue', COALESCE((SELECT SUM(final_amount) FROM completed_prev), 0),
      'revenueChange', CASE WHEN COALESCE((SELECT SUM(final_amount) FROM completed_prev), 0) = 0 THEN NULL
        ELSE ((COALESCE((SELECT SUM(final_amount) FROM completed_now), 0) - (SELECT SUM(final_amount) FROM completed_prev))
          / (SELECT SUM(final_amount) FROM completed_prev)) * 100 END,
      'collectedRevenue', COALESCE((SELECT SUM(collected) FROM completed_now), 0),
      'outstanding', COALESCE((SELECT SUM(GREATEST(final_amount - collected, 0)) FROM completed_now), 0),
      'bookings', (SELECT COUNT(*) FROM created_now),
      'previousBookings', (SELECT COUNT(*) FROM created_prev),
      'bookingsChange', CASE WHEN (SELECT COUNT(*) FROM created_prev) = 0 THEN NULL
        ELSE (((SELECT COUNT(*) FROM created_now) - (SELECT COUNT(*) FROM created_prev))::numeric / (SELECT COUNT(*) FROM created_prev)) * 100 END,
      'completed', (SELECT COUNT(*) FROM completed_now),
      'completionPct', CASE WHEN (SELECT COUNT(*) FROM created_now) = 0 THEN 0
        ELSE ((SELECT COUNT(*) FROM completed_now)::numeric / (SELECT COUNT(*) FROM created_now)) * 100 END,
      'cancelled', (SELECT COUNT(*) FROM cancelled_now),
      'previousCancelled', (SELECT COUNT(*) FROM cancelled_prev),
      'cancellationPct', CASE WHEN (SELECT COUNT(*) FROM created_now) = 0 THEN 0
        ELSE ((SELECT COUNT(*) FROM cancelled_now)::numeric / (SELECT COUNT(*) FROM created_now)) * 100 END,
      'cancellationChange', CASE
        WHEN (SELECT COUNT(*) FROM created_prev) = 0 THEN NULL
        WHEN ((SELECT COUNT(*) FROM cancelled_prev)::numeric / (SELECT COUNT(*) FROM created_prev)) = 0 THEN NULL
        ELSE (
          (((SELECT COUNT(*) FROM cancelled_now)::numeric / NULLIF((SELECT COUNT(*) FROM created_now), 0))
            - ((SELECT COUNT(*) FROM cancelled_prev)::numeric / (SELECT COUNT(*) FROM created_prev)))
          / ((SELECT COUNT(*) FROM cancelled_prev)::numeric / (SELECT COUNT(*) FROM created_prev))
        ) * 100 END,
      'avgTicket', CASE WHEN (SELECT COUNT(*) FROM completed_now) = 0 THEN 0
        ELSE COALESCE((SELECT SUM(final_amount) FROM completed_now), 0)::numeric / (SELECT COUNT(*) FROM completed_now) END,
      'pending', (SELECT COUNT(*) FROM created_now WHERE status = 'pending')
        + (SELECT COUNT(*) FROM created_now WHERE status IN ('assigned', 'accepted', 'in_progress')),
      'awaitingAssignment', (SELECT COUNT(*) FROM created_now WHERE status = 'pending'),
      'assignedOpen', (SELECT COUNT(*) FROM created_now WHERE status IN ('assigned', 'accepted', 'in_progress'))
    ),
    'revenueByMonth', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'month', month,
        'revenue', revenue,
        'bookings', bookings,
        'collected', collected,
        'previousRevenue', COALESCE(previous_revenue, 0)
      ) ORDER BY month)
      FROM month_chart
      WHERE month >= to_char(p_from AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM')
    ), '[]'::jsonb),
    'mom', jsonb_build_object(
      'currentMonth', to_char(p_month_start AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM'),
      'currentRevenue', COALESCE((SELECT SUM(final_amount) FROM completed_month), 0),
      'previousMonth', to_char(p_prev_month_start AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM'),
      'previousRevenue', COALESCE((SELECT SUM(final_amount) FROM completed_prev_month), 0),
      'difference', COALESCE((SELECT SUM(final_amount) FROM completed_month), 0) - COALESCE((SELECT SUM(final_amount) FROM completed_prev_month), 0),
      'growthPct', CASE WHEN COALESCE((SELECT SUM(final_amount) FROM completed_prev_month), 0) = 0 THEN NULL
        ELSE ((COALESCE((SELECT SUM(final_amount) FROM completed_month), 0) - (SELECT SUM(final_amount) FROM completed_prev_month))
          / (SELECT SUM(final_amount) FROM completed_prev_month)) * 100 END
    ),
    'revenueTrend', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('period', period, 'revenue', revenue, 'bookings', bookings) ORDER BY period)
      FROM trend_rows
    ), '[]'::jsonb),
    'trendMode', CASE WHEN p_trend = 'week' THEN 'week' ELSE 'month' END,
    'technicians', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', id, 'name', name, 'rank', rank, 'assigned', assigned, 'completed', completed,
        'pending', pending, 'cancelled', cancelled, 'completionPct', completion_pct,
        'cancellationPct', cancellation_pct, 'revenue', revenue, 'avgTicket', avg_ticket
      ) ORDER BY rank)
      FROM ranked
    ), '[]'::jsonb),
    'technicianMonths', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'technicianId', m.technician_id,
        'technician', COALESCE(t.name, 'Unknown technician'),
        'month', m.month,
        'assigned', m.assigned,
        'completed', m.completed,
        'cancelled', m.cancelled,
        'pending', m.pending,
        'revenue', m.revenue
      ) ORDER BY m.month, t.name)
      FROM matrix m
      LEFT JOIN public.technicians t ON t.id = m.technician_id
    ), '[]'::jsonb),
    'services', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'category', category, 'revenue', revenue, 'jobs', jobs, 'lines', lines
      ) ORDER BY revenue DESC)
      FROM (
        SELECT category, SUM(line_revenue) AS revenue, COUNT(DISTINCT booking_id) AS jobs, SUM(qty) AS lines
        FROM service_lines
        GROUP BY category
      ) s
    ), '[]'::jsonb),
    'customers', jsonb_build_object(
      'customers', (SELECT COUNT(*) FROM customer_ids),
      'newCustomers', (
        SELECT COUNT(*) FROM customer_ids c
        JOIN first_booking f ON f.user_id = c.user_id
        WHERE f.first_at >= p_from AND f.first_at < p_to
      ),
      'returningCustomers', (
        SELECT COUNT(*) FROM customer_ids c
        JOIN first_booking f ON f.user_id = c.user_id
        WHERE f.first_at < p_from OR f.first_at >= p_to
      ),
      'repeatCustomers', (
        SELECT COUNT(*) FROM (
          SELECT user_id FROM created_now GROUP BY user_id HAVING COUNT(*) > 1
        ) r
      ),
      'repeatRate', CASE WHEN (SELECT COUNT(*) FROM customer_ids) = 0 THEN 0
        ELSE ((SELECT COUNT(*) FROM (SELECT user_id FROM created_now GROUP BY user_id HAVING COUNT(*) > 1) r)::numeric
          / (SELECT COUNT(*) FROM customer_ids)) * 100 END
    ),
    'statusMix', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('status', status, 'count', count) ORDER BY ord)
      FROM (
        SELECT s.status, s.ord, COUNT(c.id) AS count
        FROM (VALUES
          ('pending', 1), ('assigned', 2), ('accepted', 3), ('in_progress', 4), ('completed', 5), ('cancelled', 6)
        ) AS s(status, ord)
        LEFT JOIN created_now c ON c.status = s.status
        GROUP BY s.status, s.ord
      ) x
    ), '[]'::jsonb),
    'efficiency', jsonb_build_object(
      'avgAssignHours', (SELECT avg_assign_hours FROM efficiency),
      'avgCompleteHours', (SELECT avg_complete_hours FROM efficiency)
    ),
    'filterOptions', jsonb_build_object(
      'technicians', COALESCE((
        SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name) ORDER BY name)
        FROM public.technicians
      ), '[]'::jsonb),
      'serviceTypes', COALESCE((
        SELECT jsonb_agg(service_type ORDER BY service_type)
        FROM (SELECT DISTINCT COALESCE(service_type, 'other') AS service_type FROM public.services) s
      ), '[]'::jsonb)
    ),
    'limitations', jsonb_build_array(
      'Ticket reassignment history is not stored. Revenue, assignment, and cancellation are attributed to the technician currently on the booking.',
      'Cancellations with no technician are excluded from technician cancellation rates.',
      'Service revenue uses booking line price × quantity. Tax, travel, and discounts stay on the booking total, so category revenue may not equal completed booking revenue.',
      CASE WHEN (SELECT COUNT(*) FROM money WHERE status = 'completed' AND completed_at IS NULL) > 0
        THEN (SELECT COUNT(*) FROM money WHERE status = 'completed' AND completed_at IS NULL)::text || ' completed bookings have no completed_at; updated_at was used.'
        ELSE NULL END,
      CASE WHEN (SELECT COUNT(*) FROM money WHERE status = 'cancelled' AND cancelled_at IS NULL) > 0
        THEN (SELECT COUNT(*) FROM money WHERE status = 'cancelled' AND cancelled_at IS NULL)::text || ' cancelled bookings have no cancelled_at; updated_at was used.'
        ELSE NULL END,
      CASE WHEN (SELECT COUNT(*) FROM money WHERE technician_id IS NOT NULL AND assigned_at IS NULL) > 0
        THEN (SELECT COUNT(*) FROM money WHERE technician_id IS NOT NULL AND assigned_at IS NULL)::text || ' assigned bookings have no assigned_at; created_at was used.'
        ELSE NULL END
    )
  ) INTO result;

  result := jsonb_set(
    result,
    '{limitations}',
    COALESCE((
      SELECT jsonb_agg(value)
      FROM jsonb_array_elements(result->'limitations') value
      WHERE value <> 'null'::jsonb AND jsonb_typeof(value) = 'string'
    ), '[]'::jsonb)
  );

  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_technician_tickets(
  p_technician_id uuid,
  p_from timestamptz,
  p_to timestamptz,
  p_page integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH matched AS (
    SELECT b.id, b.booking_date, b.status, COALESCE(b.final_amount, 0) AS final_amount, b.created_at
    FROM public.bookings b
    WHERE b.technician_id = p_technician_id
      AND (
        (b.created_at >= p_from AND b.created_at < p_to)
        OR (b.assigned_at >= p_from AND b.assigned_at < p_to)
        OR (COALESCE(b.completed_at, b.updated_at) >= p_from AND COALESCE(b.completed_at, b.updated_at) < p_to AND b.status = 'completed')
        OR (COALESCE(b.cancelled_at, b.updated_at) >= p_from AND COALESCE(b.cancelled_at, b.updated_at) < p_to AND b.status = 'cancelled')
      )
  ),
  page AS (
    SELECT * FROM matched
    ORDER BY created_at DESC
    OFFSET GREATEST(p_page, 0) * 20
    LIMIT 20
  )
  SELECT jsonb_build_object(
    'total', (SELECT COUNT(*) FROM matched),
    'page', GREATEST(p_page, 0),
    'pageSize', 20,
    'tickets', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'id', p.id,
        'date', p.booking_date,
        'status', p.status,
        'amount', p.final_amount,
        'services', COALESCE((
          SELECT jsonb_agg(bi.service_name)
          FROM public.booking_items bi
          WHERE bi.booking_id = p.id
        ), '[]'::jsonb)
      ) ORDER BY p.created_at DESC)
      FROM page p
    ), '[]'::jsonb)
  );
$$;

REVOKE ALL ON FUNCTION public.admin_analytics(timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_technician_tickets(uuid, timestamptz, timestamptz, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_analytics(timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, timestamptz, uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_technician_tickets(uuid, timestamptz, timestamptz, integer) TO service_role;
