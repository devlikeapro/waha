build-all: build-plus build-chrome build-gows build-noweb

build:
	docker build . -t devlikeapro/waha

build-plus:
	docker build . -t devlikeapro/waha-plus

build-chrome:
	docker build . -t devlikeapro/waha-plus:chrome --build-arg USE_BROWSER=chrome

build-noweb:
	docker build . -t devlikeapro/waha-plus:noweb --build-arg USE_BROWSER=none --build-arg WHATSAPP_DEFAULT_ENGINE=NOWEB

build-gows:
	docker build . -t devlikeapro/waha-plus:gows --build-arg USE_BROWSER=none --build-arg WHATSAPP_DEFAULT_ENGINE=GOWS

test-docker:
	docker build . --target test

build-ssh:
	# check IMAGE provided
	@[ "${IMAGE}" ]  || ( echo "Add APP: make build-ssh image=devlikeapro/waha"; exit 1 );
	eval $(ssh-agent) && \
	ssh-add ~/.ssh/id_rsa && \
	docker buildx build --ssh default=${SSH_AUTH_SOCK} . -t ${IMAGE} --build-arg USE_BROWSER=none

stop:
	docker stop waha

clean: stop
	sudo rm -rf .sessions

push:
	docker push devlikeapro/waha

for-swagger:
	export WHATSAPP_SWAGGER_CONFIG_ADVANCED=true && export WHATSAPP_SWAGGER_PASSWORD=666 && yarn start

up-noweb:
	yarn up @adiwajshing/baileys@github:devlikeapro/Baileys#fork-master-2026-04-28

up-noweb-libsignal:
	yarn up libsignal@github:devlikeapro/libsignal-node#fork-master

up-webjs:
	yarn up whatsapp-web.js@github:devlikeapro/whatsapp-web.js#fork-main-2026-06-26

link-webjs:
	yarn up whatsapp-web.js@link:../whatsapp-web.js

unlink-webjs: up-webjs

rebuild-noweb:
	cd ../Baileys && yarn build

link-noweb: rebuild-noweb
	yarn up @adiwajshing/baileys@link:../Baileys

unlink-noweb: up-noweb

up-chatwoot-sdk:
	yarn up @devlikeapro/chatwoot-sdk@github:devlikeapro/chatwoot-sdk#master

rebuild-chatwoot-sdk:
	cd ../chatwoot-sdk && npm install && npm run build

link-chatwoot-sdk: rebuild-chatwoot-sdk
	yarn add @devlikeapro/chatwoot-sdk@link:../chatwoot-sdk

unlink-chatwoot-sdk: up-chatwoot-sdk

up-wpp:
	SHARP_IGNORE_GLOBAL_LIBVIPS=1 yarn up @wppconnect-team/wppconnect@github:wppconnect-team/wppconnect#master
	SHARP_IGNORE_GLOBAL_LIBVIPS=1 yarn up @wppconnect/wa-js@github:wppconnect-team/wa-js#main

up-rust-bridge:
	yarn up -R whatsapp-rust-bridge

start-proxy:
	docker run --rm -d --name squid-container -e TZ=UTC -p 3128:3128 ubuntu/squid:5.2-22.04_beta

proto-gows:
	node scripts/gows-proto.js build --dir ../gows/proto

gows:
	cd ../gows && \
	(export PATH=${HOME}/go/bin:${PATH} || echo failed) && \
	make all

ORIGIN ?= waha-plus
CORE_REMOTE ?= waha

release:
	node scripts/release.js

release-push: release
	git push $(ORIGIN) core plus
	git push --force-with-lease $(ORIGIN) dev
	git push $(CORE_REMOTE) core

up-dashboard:
	node scripts/up-dashboard.js

copy-dashboard:
	cd ../waha-hub/ui && \
	make copy-waha

# Run ChatWoot stack (postgres, redis, chatwoot, sidekiq) for local development - without WAHA itself
CHATWOOT_COMPOSE = docker compose -f docker-compose/chatwoot/docker-compose.yaml

dev-chatwoot-up:
	$(CHATWOOT_COMPOSE) up -d postgres redis
	$(CHATWOOT_COMPOSE) run --rm chatwoot bundle exec rails db:chatwoot_prepare
	$(CHATWOOT_COMPOSE) up -d chatwoot chatwoot-sidekiq
	@echo ""
	@echo "ChatWoot: http://localhost:3009"
	@echo ""
	@echo "Run WAHA on the host with:"
	@echo "WAHA_APPS_ENABLED=True;REDIS_URL=redis://:redis@localhost:6379;WAHA_BASE_URL=http://host.docker.internal:3000;WAHA_PUBLIC_URL=http://localhost:3000;WHATSAPP_SESSIONS_POSTGRESQL_URL=postgres://postgres:postgres@localhost:5432/postgres?sslmode=disable"
	@echo ""
	@echo "In ChatWoot - inbox webhook URL must point to the host via 'host.docker.internal':"
	@echo "  http://host.docker.internal:3000/webhooks/chatwoot/{session}/{appId}"
	@echo "In WAHA - app config 'url': http://localhost:3009"

dev-chatwoot-down:
	$(CHATWOOT_COMPOSE) down
