"use strict";

module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        LOCK TABLE public.reservas IN ACCESS EXCLUSIVE MODE;
        CREATE SEQUENCE public.reservas_id_seq AS bigint;
        SELECT setval(
          'public.reservas_id_seq',
          COALESCE((SELECT max(substring(id FROM '^res-([0-9]+)$')::bigint)
                    FROM public.reservas WHERE id ~ '^res-[0-9]+$'), 0) + 1,
          false
        );
        CREATE FUNCTION public.siguiente_id_reserva() RETURNS text
          LANGUAGE sql VOLATILE
          SET search_path = pg_catalog
          AS $$
            SELECT 'res-' || lpad(n, greatest(4, length(n)), '0')
            FROM (SELECT nextval('public.reservas_id_seq'::regclass)::text AS n) AS numero
          $$;
        ALTER TABLE public.reservas ALTER COLUMN id
          SET DEFAULT public.siguiente_id_reserva();
        DO $$
        BEGIN
          IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'reservas_app') THEN
            GRANT USAGE ON SEQUENCE public.reservas_id_seq TO reservas_app;
          END IF;
        END $$;
      `, { transaction });
    });
  },
  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        ALTER TABLE public.reservas ALTER COLUMN id DROP DEFAULT;
        DROP FUNCTION public.siguiente_id_reserva();
        DROP SEQUENCE public.reservas_id_seq;
      `, { transaction });
    });
  }
};
